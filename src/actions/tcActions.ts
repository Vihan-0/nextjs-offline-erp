"use server";

import prisma from "@/lib/prisma";
import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { recordAuditLogAction } from "./audit";
import { verifyDirectorSession } from "./auth";
import { getStudentPendingFeeSummary, type StudentPendingFeeSummary } from "./feeActions";
import { parseSessionStartYear } from "@/lib/classHierarchy";
import { formatStudentFullName } from "@/lib/studentName";
import { saveEnclosureFile } from "@/lib/fileUpload";

// ─────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────

/**
 * Generates the next sequential TC number (`TC/<YEAR>/<NNN>`) by finding the
 * highest existing numeric suffix for that year (never `count() + 1`).
 */
export async function generateTCNumber(year: number): Promise<string> {
  const prefix = `TC/${year}/`;
  const existing = await prisma.transferCertificateRecord.findMany({
    where: { tcNumber: { startsWith: prefix } },
    select: { tcNumber: true },
  });

  let maxSeq = 0;
  for (const r of existing) {
    const suffix = r.tcNumber.slice(prefix.length);
    const num = parseInt(suffix, 10);
    if (!isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

/** Revalidates all ERP surfaces impacted by TC issuance, cancellation, or receiver updates. */
function revalidateAllTCSurfaces(srNumber: string, traceCode?: string) {
  try {
    const encodedSr = encodeURIComponent(srNumber);
    revalidatePath("/");
    revalidatePath("/directory");
    revalidatePath("/fees");
    revalidatePath("/tc-register");
    revalidatePath("/registers/data-entry");
    revalidatePath("/director-dashboard");
    revalidatePath("/approvals");
    revalidatePath(`/students/${encodedSr}`);
    revalidatePath(`/students/${encodedSr}/transfer-certificate`);
    if (traceCode) {
      revalidatePath(`/verify/${encodeURIComponent(traceCode)}`);
    }
  } catch {
    // Safe outside Next.js request context (e.g., CLI scripts)
  }
}

/** Compute human-readable years studied from admission → leaving date */
function computeYearsStudied(admissionDate: Date | null, leavingDate: Date): string {
  if (!admissionDate) return "—";
  const admYear = admissionDate.getFullYear();
  const leavYear = leavingDate.getFullYear();
  const diffYears = Math.max(0, leavYear - admYear);
  const suffix = diffYears === 1 ? "Year" : "Years";
  return `${admYear} – ${leavYear} (${diffYears} ${suffix})`;
}

// ─────────────────────────────────────────────────────
// ISSUE TRANSFER CERTIFICATE
// ─────────────────────────────────────────────────────

export interface IssueTCPayload {
  studentSrNumber: string;
  leavingClass: string;
  leavingDate: string; // ISO date string
  tcNumber?: string;
  promotedTo?: string;
  feeDuesStatus?: string;
  issuedBy?: string;
  reasonForLeaving?: string;
  conduct?: string;
  remarks?: string;
  allowPendingFeesOverride?: boolean;
}

export async function issueTransferCertificate(payload: IssueTCPayload) {
  try {
    const {
      studentSrNumber,
      leavingClass,
      leavingDate,
      tcNumber: requestedTcNumber,
      promotedTo,
      feeDuesStatus,
      issuedBy,
      reasonForLeaving,
      conduct,
      remarks,
      allowPendingFeesOverride = false,
    } = payload;

    if (!studentSrNumber || !leavingClass || !leavingDate) {
      return {
        success: false,
        error: "Student SR number, leaving class, and leaving date are required.",
      };
    }

    const srUpper = studentSrNumber.trim().toUpperCase();
    const leaving = new Date(leavingDate);
    if (isNaN(leaving.getTime())) {
      return { success: false, error: "Invalid leaving date supplied." };
    }

    // Fetch student, parents, sessions, and any existing TC records
    const student = await prisma.student.findUnique({
      where: { srNumber: srUpper },
      include: {
        parents: true,
        academicSessions: true,
        tcRecords: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!student) {
      return { success: false, error: `Student with SR Number "${srUpper}" not found.` };
    }

    // 1. Block duplicate issuance if student is already frozen or has an active ISSUED TC
    const activeTC = student.tcRecords.find((r) => r.status === "ISSUED");
    if (student.recordStatus === "TC_ISSUED" || activeTC) {
      return {
        success: false,
        error: `Transfer Certificate already issued for ${srUpper}${
          activeTC ? ` (${activeTC.tcNumber})` : ""
        }. Cancel the existing TC first if re-issuance is required.`,
      };
    }

    // 2. Block duplicate pending ISSUE_TC requests
    const existingPendingTCReq = await prisma.studentEditRequest.findFirst({
      where: {
        studentSrNumber: srUpper,
        status: "PENDING",
        changeType: "ISSUE_TC",
      },
      select: { id: true },
    });

    if (existingPendingTCReq) {
      return {
        success: false,
        error: `A Transfer Certificate request for ${srUpper} is already pending Director approval in /approvals.`,
      };
    }

    // 3. Pull live fee dues from the Fees Portal ledger
    const pendingFeeSummary: StudentPendingFeeSummary = await getStudentPendingFeeSummary(srUpper);

    if (pendingFeeSummary.hasPendingDues && !allowPendingFeesOverride) {
      return {
        success: false,
        requiresFeeOverride: true,
        pendingFeeSummary,
        error: `Pending fee dues detected (${pendingFeeSummary.feeDuesStatusLabel}). Clear dues in the Fees Portal or confirm explicit override to proceed.`,
      };
    }

    const resolvedFeeDuesStatus = pendingFeeSummary.hasPendingDues
      ? feeDuesStatus?.trim() && feeDuesStatus.trim().toUpperCase() !== "NIL"
        ? feeDuesStatus.trim()
        : pendingFeeSummary.feeDuesStatusLabel
      : feeDuesStatus?.trim() || "NIL (All Dues Cleared)";

    // Chronologically earliest session for accurate admission date & class fallback
    const sortedSessions = [...student.academicSessions].sort((a, b) => {
      const yA = parseSessionStartYear(a.sessionYear) ?? 0;
      const yB = parseSessionStartYear(b.sessionYear) ?? 0;
      if (yA !== yB) return yA - yB;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
    const earliestSession = sortedSessions[0];

    const admissionDate =
      student.admissionDate || (earliestSession ? new Date(earliestSession.createdAt) : null);
    const admissionClass = student.admissionClass || earliestSession?.className || null;

    const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
    const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
    const studentName = formatStudentFullName(
      student.firstName,
      student.middleName,
      student.lastName
    );
    const fatherName = father ? `${father.firstName} ${father.lastName}`.trim() : "—";
    const motherName = mother ? `${mother.firstName} ${mother.lastName}`.trim() : undefined;

    const yearsStudied = computeYearsStudied(admissionDate, leaving);
    const year = leaving.getFullYear();
    const customTcNumber = requestedTcNumber?.trim() || undefined;
    const resolvedIssuedBy = issuedBy?.trim() || "Principal";

    const isDirector = await verifyDirectorSession();

    if (isDirector) {
      // ═══════════════════════════════════════════════════════════════
      // DIRECTOR PATH: Atomically assign TC number, create TC & freeze
      // ═══════════════════════════════════════════════════════════════
      const traceCode = `TC-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

      const result = await prisma.$transaction(async (tx) => {
        // Re-check inside transaction for race safety
        const currentStudent = await tx.student.findUnique({
          where: { srNumber: srUpper },
          select: { recordStatus: true },
        });
        if (currentStudent?.recordStatus === "TC_ISSUED") {
          throw new Error(`Scholar ${srUpper} already has an issued TC.`);
        }

        let finalTcNumber = customTcNumber;

        if (finalTcNumber) {
          const collision = await tx.transferCertificateRecord.findUnique({
            where: { tcNumber: finalTcNumber },
          });
          if (collision) {
            if (collision.studentSrNumber !== srUpper) {
              throw new Error(
                `TC Number "${finalTcNumber}" is already assigned to scholar ${collision.studentSrNumber} (${collision.studentName}). Cross-student overwrite blocked.`
              );
            }
            throw new Error(
              `TC Number "${finalTcNumber}" already exists in the archive (status: ${collision.status}). Use a new TC number.`
            );
          }
        } else {
          // Atomic max-suffix generation inside transaction (never count()+1)
          const prefix = `TC/${year}/`;
          const existingForYear = await tx.transferCertificateRecord.findMany({
            where: { tcNumber: { startsWith: prefix } },
            select: { tcNumber: true },
          });
          let maxSeq = 0;
          for (const r of existingForYear) {
            const num = parseInt(r.tcNumber.slice(prefix.length), 10);
            if (!isNaN(num) && num > maxSeq) maxSeq = num;
          }
          finalTcNumber = `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
        }

        const savedTC = await tx.transferCertificateRecord.create({
          data: {
            studentSrNumber: srUpper,
            tcNumber: finalTcNumber,
            studentName,
            fatherName,
            motherName: motherName ?? null,
            admissionClass,
            leavingClass: leavingClass.trim(),
            admissionDate,
            leavingDate: leaving,
            yearsStudied,
            issuedBy: resolvedIssuedBy,
            reasonForLeaving: reasonForLeaving?.trim() || "Parent's Request",
            conduct: conduct?.trim() || "Good",
            promotedTo: promotedTo?.trim() || null,
            feeDuesStatus: resolvedFeeDuesStatus,
            remarks: remarks?.trim() || null,
            traceCode,
            status: "ISSUED",
          },
        });

        // Freeze student record
        await tx.student.update({
          where: { srNumber: srUpper },
          data: { recordStatus: "TC_ISSUED" },
        });

        return savedTC;
      });

      // Record unified AuditLog OUTSIDE transaction with IDENTICAL traceCode
      await recordAuditLogAction({
        actionType: "ISSUE_TC",
        studentSrNumber: srUpper,
        traceCode: result.traceCode,
        details: {
          tcNumber: result.tcNumber,
          studentName,
          fatherName,
          leavingClass: result.leavingClass,
          leavingDate: result.leavingDate.toISOString(),
          promotedTo: result.promotedTo || "—",
          conduct: result.conduct,
          reasonForLeaving: result.reasonForLeaving,
          feeDuesStatus: result.feeDuesStatus,
          pendingFeeAmountAtIssuance: pendingFeeSummary.totalPendingBalance,
          overdueMonthsAtIssuance: pendingFeeSummary.overdueMonthsCount,
          pendingFeesOverrideUsed: Boolean(pendingFeeSummary.hasPendingDues && allowPendingFeesOverride),
          issuedBy: result.issuedBy,
          traceCode: result.traceCode,
          status: "TC_ISSUED_FROZEN",
        },
      });

      revalidateAllTCSurfaces(srUpper, result.traceCode);

      return {
        success: true,
        isDirector: true,
        staged: false,
        message: `Transfer Certificate ${result.tcNumber} officially issued. Scholar record is now frozen in the TC Register.`,
        tcRecord: result,
      };
    } else {
      // ═══════════════════════════════════════════════════════════════
      // STAFF PATH (MAKER-CHECKER): Stage request — DO NOT pre-assign
      // sequential TC number here (assigned atomically on Director approval)
      // ═══════════════════════════════════════════════════════════════
      if (customTcNumber) {
        const collision = await prisma.transferCertificateRecord.findUnique({
          where: { tcNumber: customTcNumber },
          select: { studentSrNumber: true },
        });
        if (collision) {
          return {
            success: false,
            error: `TC Number "${customTcNumber}" is already assigned to scholar ${collision.studentSrNumber}. Leave TC Number blank for automatic assignment.`,
          };
        }
      }

      const proposedData = JSON.stringify({
        _editType: "ISSUE_TC",
        studentSrNumber: srUpper,
        customTcNumber: customTcNumber || null,
        leavingClass: leavingClass.trim(),
        leavingDate: leaving.toISOString(),
        reasonForLeaving: reasonForLeaving?.trim() || "Parent's Request",
        conduct: conduct?.trim() || "Good",
        promotedTo: promotedTo?.trim() || "",
        feeDuesStatus: resolvedFeeDuesStatus,
        pendingFeeAmount: pendingFeeSummary.totalPendingBalance,
        overdueMonthsCount: pendingFeeSummary.overdueMonthsCount,
        allowPendingFeesOverride: Boolean(allowPendingFeesOverride),
        issuedBy: resolvedIssuedBy,
        remarks: remarks?.trim() || "",
        yearsStudied,
      });

      const stagedReq = await prisma.studentEditRequest.create({
        data: {
          studentSrNumber: srUpper,
          changeType: "ISSUE_TC",
          proposedData,
          status: "PENDING",
          submittedBy: "Staff Member",
        },
      });

      await recordAuditLogAction({
        actionType: "EDIT_REQUEST_SUBMITTED",
        studentSrNumber: srUpper,
        prefix: "ESTG",
        details: {
          requestId: stagedReq.id,
          editType: "ISSUE_TC",
          customTcNumber: customTcNumber || "AUTO_ON_APPROVAL",
          leavingClass: leavingClass.trim(),
          leavingDate: leaving.toISOString(),
          issuedBy: resolvedIssuedBy,
          feeDuesStatus: resolvedFeeDuesStatus,
          pendingFeeAmount: pendingFeeSummary.totalPendingBalance,
          status: "PENDING_DIRECTOR_APPROVAL",
        },
      });

      revalidateAllTCSurfaces(srUpper);

      return {
        success: true,
        isDirector: false,
        staged: true,
        message: `Transfer Certificate request for ${studentName} (${srUpper}) submitted to Director's Approval Desk for executive clearance.`,
      };
    }
  } catch (error) {
    console.error("Failed to issue TC:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to issue TC.",
    };
  }
}

// ─────────────────────────────────────────────────────
// UPLOAD SCANNED COUNTERSIGNED TC DOCUMENT
// ─────────────────────────────────────────────────────

export async function uploadScannedTCDocumentAction(tcId: string, formData: FormData) {
  try {
    if (!tcId) {
      return { success: false, error: "TC Record ID is required." };
    }

    const existing = await prisma.transferCertificateRecord.findUnique({
      where: { id: tcId },
    });

    if (!existing) {
      return { success: false, error: "Transfer Certificate record not found." };
    }

    const file = formData.get("file");
    const savedFilename = await saveEnclosureFile(file, {
      scope: "production",
      allowPdf: true,
      fieldLabel: "Scanned Countersigned TC",
    });

    if (!savedFilename) {
      return { success: false, error: "Please select a PDF or image file to upload." };
    }

    const updated = await prisma.transferCertificateRecord.update({
      where: { id: tcId },
      data: { scannedDocPath: savedFilename },
    });

    await recordAuditLogAction({
      actionType: "TC_SCANNED_UPLOADED",
      studentSrNumber: existing.studentSrNumber,
      prefix: "TCSCN",
      details: {
        tcId: existing.id,
        tcNumber: existing.tcNumber,
        scannedDocPath: savedFilename,
        uploadedAt: new Date().toISOString(),
      },
    });

    revalidateAllTCSurfaces(existing.studentSrNumber, existing.traceCode);

    return {
      success: true,
      scannedDocPath: savedFilename,
      tcRecord: updated,
      message: `Scanned copy uploaded for ${existing.tcNumber}.`,
    };
  } catch (error) {
    console.error("Failed to upload scanned TC:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to upload scanned TC document.",
    };
  }
}

// ─────────────────────────────────────────────────────
// UPDATE TC RECEIVER DETAILS (Audited; Director can edit post-SIGNED)
// ─────────────────────────────────────────────────────

export interface UpdateTCReceiverPayload {
  tcId: string;
  receivedByName: string;
  receivedByRelation: string;
  receivedDate?: string;
  receiptSignatureStatus: "SIGNED" | "PENDING_COLLECTION";
}

export async function updateTCReceiverDetails(payload: UpdateTCReceiverPayload) {
  try {
    const { tcId, receivedByName, receivedByRelation, receivedDate, receiptSignatureStatus } =
      payload;

    if (!tcId || !receivedByName?.trim()) {
      return { success: false, error: "TC ID and receiver name are required." };
    }

    const existing = await prisma.transferCertificateRecord.findUnique({
      where: { id: tcId },
    });

    if (!existing) {
      return { success: false, error: "Transfer Certificate record not found." };
    }

    if (existing.status === "CANCELLED") {
      return { success: false, error: "Cannot record collection details for a cancelled TC." };
    }

    const isDirector = await verifyDirectorSession();
    if (existing.receiptSignatureStatus === "SIGNED" && !isDirector) {
      return {
        success: false,
        error: "Receiver details are locked after signing. Director login is required to correct typos.",
      };
    }

    const parsedDate = receivedDate ? new Date(receivedDate) : new Date();
    if (isNaN(parsedDate.getTime())) {
      return { success: false, error: "Invalid collection date." };
    }

    const updated = await prisma.transferCertificateRecord.update({
      where: { id: tcId },
      data: {
        receivedByName: receivedByName.trim(),
        receivedByRelation: receivedByRelation.trim() || "Father",
        receivedDate: parsedDate,
        receiptSignatureStatus,
      },
    });

    await recordAuditLogAction({
      actionType: "TC_RECEIVER_UPDATED",
      studentSrNumber: existing.studentSrNumber,
      prefix: "TCRCV",
      details: {
        tcId: existing.id,
        tcNumber: existing.tcNumber,
        receivedByName: updated.receivedByName,
        receivedByRelation: updated.receivedByRelation,
        receivedDate: updated.receivedDate?.toISOString(),
        receiptSignatureStatus: updated.receiptSignatureStatus,
        updatedBy: isDirector ? "Director (Executive Key)" : "Staff Member",
      },
    });

    revalidateAllTCSurfaces(existing.studentSrNumber, existing.traceCode);

    return { success: true, tcRecord: updated };
  } catch (error) {
    console.error("Failed to update TC receiver:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update receiver details.",
    };
  }
}

// ─────────────────────────────────────────────────────
// DIRECTOR TC CANCELLATION & RE-ADMISSION
// ─────────────────────────────────────────────────────

export async function cancelTransferCertificateAction(tcId: string, cancelReason: string) {
  try {
    const isDirector = await verifyDirectorSession();
    if (!isDirector) {
      return {
        success: false,
        error: "Unauthorized. Director Master Key login is required to cancel a Transfer Certificate.",
      };
    }

    const cleanReason = cancelReason?.trim() || "";
    if (!cleanReason) {
      return { success: false, error: "A mandatory cancellation reason is required." };
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      const existing = await tx.transferCertificateRecord.findUnique({
        where: { id: tcId },
      });

      if (!existing) {
        throw new Error("Transfer Certificate record not found.");
      }

      if (existing.status === "CANCELLED") {
        throw new Error(`Transfer Certificate ${existing.tcNumber} is already cancelled.`);
      }

      const updatedTC = await tx.transferCertificateRecord.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: cleanReason,
        },
      });

      // Unfreeze student record & restore to active APPROVED status
      await tx.student.update({
        where: { srNumber: existing.studentSrNumber },
        data: { recordStatus: "APPROVED" },
      });

      return updatedTC;
    });

    await recordAuditLogAction({
      actionType: "TC_CANCELLED",
      studentSrNumber: cancelled.studentSrNumber,
      prefix: "TCCAN",
      details: {
        tcId: cancelled.id,
        tcNumber: cancelled.tcNumber,
        tcTraceCode: cancelled.traceCode,
        cancelReason: cleanReason,
        cancelledAt: cancelled.cancelledAt?.toISOString(),
        cancelledBy: "Director (Executive Key)",
        studentRestoredStatus: "APPROVED",
      },
    });

    revalidateAllTCSurfaces(cancelled.studentSrNumber, cancelled.traceCode);

    return {
      success: true,
      tcRecord: cancelled,
      message: `TC ${cancelled.tcNumber} has been cancelled and Scholar ${cancelled.studentSrNumber} has been restored to Active (APPROVED) status.`,
    };
  } catch (error) {
    console.error("Failed to cancel TC:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to cancel Transfer Certificate.",
    };
  }
}

// ─────────────────────────────────────────────────────
// UNIFIED TC REGISTER DASHBOARD DATA LOADER
// ─────────────────────────────────────────────────────

export interface TCRegisterRecordDTO {
  id: string;
  tcNumber: string;
  studentSrNumber: string;
  studentName: string;
  fatherName: string;
  motherName: string | null;
  leavingClass: string;
  leavingDate: string;
  yearsStudied: string;
  issueDate: string;
  issuedBy: string;
  reasonForLeaving: string | null;
  conduct: string;
  promotedTo: string | null;
  feeDuesStatus: string | null;
  receivedByName: string | null;
  receivedByRelation: string | null;
  receivedDate: string | null;
  receiptSignatureStatus: string;
  status: string;
  remarks: string | null;
  scannedDocPath: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  traceCode: string;
  student: {
    srNumber: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    fullName: string;
    photoPath: string | null;
    generalRemark: string | null;
    recordStatus: string;
  };
}

export interface EligibleTCStudentDTO {
  srNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  currentClass: string;
  fatherName: string;
  hasPendingTCRequest: boolean;
}

export async function getTCRegisterDashboardData() {
  const [tcRecordsRaw, activeStudentsRaw, pendingTCRequests, isDirector] = await Promise.all([
    prisma.transferCertificateRecord.findMany({
      include: {
        student: {
          select: {
            srNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            photoPath: true,
            generalRemark: true,
            recordStatus: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.student.findMany({
      where: {
        recordStatus: {
          notIn: ["TC_ISSUED", "REJECTED", "PASSED_OUT"],
        },
      },
      select: {
        srNumber: true,
        firstName: true,
        middleName: true,
        lastName: true,
        currentClass: true,
        admissionClass: true,
        academicSessions: {
          select: { sessionYear: true, className: true, createdAt: true },
        },
        parents: {
          select: { relationType: true, firstName: true, lastName: true },
        },
      },
      orderBy: { firstName: "asc" },
    }),
    prisma.studentEditRequest.findMany({
      where: { status: "PENDING", changeType: "ISSUE_TC" },
      select: { studentSrNumber: true },
    }),
    verifyDirectorSession(),
  ]);

  const activeIssuedSrSet = new Set(
    tcRecordsRaw.filter((r) => r.status === "ISSUED").map((r) => r.studentSrNumber)
  );
  const pendingTCSrSet = new Set(pendingTCRequests.map((r) => r.studentSrNumber));

  const tcRecords: TCRegisterRecordDTO[] = tcRecordsRaw.map((r) => ({
    id: r.id,
    tcNumber: r.tcNumber,
    studentSrNumber: r.studentSrNumber,
    studentName: r.studentName,
    fatherName: r.fatherName,
    motherName: r.motherName,
    leavingClass: r.leavingClass,
    leavingDate: r.leavingDate.toISOString(),
    yearsStudied: r.yearsStudied,
    issueDate: r.issueDate.toISOString(),
    issuedBy: r.issuedBy,
    reasonForLeaving: r.reasonForLeaving,
    conduct: r.conduct,
    promotedTo: r.promotedTo,
    feeDuesStatus: r.feeDuesStatus,
    receivedByName: r.receivedByName,
    receivedByRelation: r.receivedByRelation,
    receivedDate: r.receivedDate ? r.receivedDate.toISOString() : null,
    receiptSignatureStatus: r.receiptSignatureStatus,
    status: r.status,
    remarks: r.remarks,
    scannedDocPath: r.scannedDocPath,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    cancelReason: r.cancelReason,
    traceCode: r.traceCode,
    student: {
      srNumber: r.student.srNumber,
      firstName: r.student.firstName,
      middleName: r.student.middleName,
      lastName: r.student.lastName,
      fullName: formatStudentFullName(
        r.student.firstName,
        r.student.middleName,
        r.student.lastName
      ),
      photoPath: r.student.photoPath,
      generalRemark: r.student.generalRemark,
      recordStatus: r.student.recordStatus,
    },
  }));

  const eligibleStudents: EligibleTCStudentDTO[] = activeStudentsRaw
    .filter((s) => !activeIssuedSrSet.has(s.srNumber))
    .map((s) => {
      const sorted = [...s.academicSessions].sort((a, b) => {
        const yA = parseSessionStartYear(a.sessionYear) ?? 0;
        const yB = parseSessionStartYear(b.sessionYear) ?? 0;
        if (yA !== yB) return yB - yA;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      const father = s.parents.find((p) => p.relationType?.toLowerCase() === "father") || s.parents[0];
      return {
        srNumber: s.srNumber,
        firstName: s.firstName,
        middleName: s.middleName,
        lastName: s.lastName,
        fullName: formatStudentFullName(s.firstName, s.middleName, s.lastName),
        currentClass: s.currentClass || sorted[0]?.className || s.admissionClass || "Class 1",
        fatherName: father ? `${father.firstName} ${father.lastName}`.trim() : "—",
        hasPendingTCRequest: pendingTCSrSet.has(s.srNumber),
      };
    });

  const activeIssuedRecords = tcRecords.filter((r) => r.status === "ISSUED");
  const stats = {
    totalIssuedActive: activeIssuedRecords.length,
    totalCancelled: tcRecords.filter((r) => r.status === "CANCELLED").length,
    signed: activeIssuedRecords.filter((r) => r.receiptSignatureStatus === "SIGNED").length,
    pendingCollection: activeIssuedRecords.filter(
      (r) => r.receiptSignatureStatus === "PENDING_COLLECTION"
    ).length,
    eligibleActiveStudents: eligibleStudents.length,
  };

  return {
    tcRecords,
    eligibleStudents,
    stats,
    isDirector,
  };
}

// ─────────────────────────────────────────────────────
// UPDATE GENERAL REMARK ON STUDENT (Frozen Guard Added)
// ─────────────────────────────────────────────────────

export async function updateStudentGeneralRemark(srNumber: string, remark: string) {
  try {
    const srUpper = srNumber.trim().toUpperCase();

    const student = await prisma.student.findUnique({
      where: { srNumber: srUpper },
      select: { recordStatus: true },
    });

    if (!student) {
      return { success: false, error: `Student "${srUpper}" not found.` };
    }

    if (student.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error:
          "This student's Transfer Certificate has been issued. Their profile is permanently frozen and general remarks cannot be edited.",
      };
    }

    await prisma.student.update({
      where: { srNumber: srUpper },
      data: { generalRemark: remark.trim() || null },
    });

    await recordAuditLogAction({
      actionType: "EDIT_DEMOGRAPHICS",
      studentSrNumber: srUpper,
      prefix: "EDT",
      details: { field: "generalRemark", updated: true },
    });

    try {
      revalidatePath(`/students/${encodeURIComponent(srUpper)}`);
    } catch {
      // Safe outside Next.js request context
    }

    return { success: true };
  } catch (error) {
    console.error("Failed to update remark:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save remark.",
    };
  }
}
