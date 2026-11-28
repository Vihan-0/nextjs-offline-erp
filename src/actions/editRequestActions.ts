"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { recordAuditLogAction, recordDeletedStudentAuditEntry } from "./audit";
import { verifyDirectorSession } from "./auth";
import { encryptData, decryptData } from "@/lib/encryption";
import { moveTempEnclosureToProduction, deleteTempEnclosure } from "@/lib/fileUpload";
import crypto from "crypto";
import { parseSessionStartYear } from "@/lib/classHierarchy";
import { formatStudentFullName } from "@/lib/studentName";
import { getStudentPendingFeeSummary } from "./feeActions";
import {
  applyPromotionBatchInsideTx,
  type ExecuteClassPromotionPayload,
} from "./promotionActions";

/**
 * Fetches all PENDING edit requests with student details for the Director's approval page.
 */
export async function getEditRequests(status: string = "PENDING") {
  const isAuthorized = await verifyDirectorSession();
  if (!isAuthorized) {
    return [];
  }

  const requests = await prisma.studentEditRequest.findMany({
    where: { status },
    include: {
      student: {
        include: {
          parents: true,
          academicSessions: { orderBy: [{ sessionYear: "desc" }, { createdAt: "desc" }], take: 1 },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Decrypt APAAR ID safely for Director side-by-side diff display
  return requests.map((req) => ({
    ...req,
    student: {
      ...req.student,
      apaarId: req.student.apaarId ? decryptData(req.student.apaarId) : null,
    },
  }));
}

/**
 * Get the count of pending edit requests for badge display.
 */
export async function getPendingEditRequestCount(): Promise<number> {
  return prisma.studentEditRequest.count({
    where: { status: "PENDING" },
  });
}

/**
 * Approves a staged edit request:
 *   1. Parse proposedData JSON → apply each field to the live Student record
 *   2. Move files from storage/enclosures/temp/ → storage/enclosures/ (production)
 *   3. Update parent records if parent fields are in the payload
 *   4. Set status = "APPROVED" and reviewedAt = now()
 *   5. Record audit log
 */
export async function approveEditRequest(requestId: string) {
  try {
    const isAuthorized = await verifyDirectorSession();
    if (!isAuthorized) {
      return {
        success: false,
        error: "Unauthorized. Valid Director session required to approve edit requests.",
      };
    }

    const request = await prisma.studentEditRequest.findUnique({
      where: { id: requestId },
      include: {
        student: {
          include: {
            parents: true,
            academicSessions: { orderBy: [{ sessionYear: "desc" }, { createdAt: "desc" }], take: 1 },
          },
        },
      },
    });

    if (!request) {
      return { success: false, error: "Edit request not found." };
    }

    if (request.status !== "PENDING") {
      return { success: false, error: `Edit request has already been ${request.status.toLowerCase()}.` };
    }

    let proposed: Record<string, unknown> = {};
    try {
      proposed = JSON.parse(request.proposedData || "{}") as Record<string, unknown>;
    } catch {
      return { success: false, error: "Edit request payload is corrupted (invalid JSON)." };
    }

    let attachedFiles: { fieldName: string; tempPath: string }[] = [];
    if (request.attachedFiles) {
      try {
        attachedFiles = JSON.parse(request.attachedFiles) as { fieldName: string; tempPath: string }[];
      } catch {
        return { success: false, error: "Attached files metadata is corrupted (invalid JSON)." };
      }
    }

    const srNumber = request.studentSrNumber;
    const student = request.student;

    // Move files from temp to production (surfaces errors instead of silently dropping files)
    const movedFiles: Record<string, string> = {};
    for (const af of attachedFiles) {
      const moved = await moveFileToProduction(af.tempPath);
      movedFiles[af.fieldName] = moved;
    }

    // Encrypt Aadhaar, APAAR & PAN consistently at rest
    const aadharRaw = proposed.aadharNumber as string | null;
    const encryptedAadhar = aadharRaw
      ? encryptData(aadharRaw.replace(/\s/g, ""))
      : undefined;

    const apaarRaw = proposed.apaarId as string | null | undefined;
    const encryptedApaar =
      apaarRaw !== undefined
        ? apaarRaw && String(apaarRaw).trim()
          ? encryptData(String(apaarRaw).replace(/\s/g, ""))
          : null
        : undefined;

    const fatherAadharRaw = proposed.fatherAadhar as string | null;
    const encryptedFatherAadhar = fatherAadharRaw
      ? encryptData(fatherAadharRaw.replace(/\s/g, ""))
      : undefined;

    const motherAadharRaw = proposed.motherAadhar as string | null;
    const encryptedMotherAadhar = motherAadharRaw
      ? encryptData(motherAadharRaw.replace(/\s/g, ""))
      : undefined;

    const parentPanRaw = proposed.parentPan as string | null;
    const encryptedParentPan = parentPanRaw
      ? encryptData(parentPanRaw.replace(/\s/g, "").toUpperCase())
      : undefined;

    // Build student update data from proposed fields
    const studentUpdate: Record<string, unknown> = {};

    const directFields = [
      "firstName", "middleName", "lastName", "gender", "bloodGroup",
      "religion", "category", "nationality",
      "medicalConditions", "allergies",
      "currentAddress", "permanentAddress",
      "penNumber", "admissionClass", "admissionSession", "currentClass",
      "miscDoc1Title", "miscDoc2Title", "miscDoc3Title", "miscDoc4Title",
    ];

    for (const field of directFields) {
      if (proposed[field] !== undefined && proposed[field] !== null) {
        studentUpdate[field] = proposed[field];
      }
    }

    if (proposed.className || proposed.currentClass) {
      studentUpdate.currentClass = (proposed.className || proposed.currentClass) as string;
    }

    if (proposed.dateOfBirth) {
      const parsedDob = new Date(proposed.dateOfBirth as string);
      if (!isNaN(parsedDob.getTime())) {
        studentUpdate.dateOfBirth = parsedDob;
      }
    }
    if (proposed.admissionDate) {
      const parsedAdm = new Date(proposed.admissionDate as string);
      if (!isNaN(parsedAdm.getTime())) {
        studentUpdate.admissionDate = parsedAdm;
      }
    }
    if (proposed.distanceFromSchool !== undefined && proposed.distanceFromSchool !== null && proposed.distanceFromSchool !== "") {
      const parsedDist = parseFloat(String(proposed.distanceFromSchool));
      if (!isNaN(parsedDist)) {
        studentUpdate.distanceFromSchool = parsedDist;
      }
    }
    if (encryptedAadhar) {
      studentUpdate.aadharNumber = encryptedAadhar;
    }
    if (encryptedApaar !== undefined) {
      studentUpdate.apaarId = encryptedApaar;
    }
    if (proposed.motherIncome !== undefined && proposed.motherIncome !== null) {
      studentUpdate.motherIncome = String(proposed.motherIncome);
    }

    // Address sync fallback
    if (proposed.address) {
      if (!studentUpdate.currentAddress) studentUpdate.currentAddress = proposed.address;
      if (!studentUpdate.permanentAddress) studentUpdate.permanentAddress = proposed.address;
    }

    // Apply file paths from moved files
    if (movedFiles.photoPath) studentUpdate.photoPath = movedFiles.photoPath;
    if (movedFiles.birthCertificatePath) studentUpdate.birthCertificatePath = movedFiles.birthCertificatePath;
    if (movedFiles.aadharCardPath) studentUpdate.aadharCardPath = movedFiles.aadharCardPath;
    if (movedFiles.transferCertificatePath) studentUpdate.transferCertificatePath = movedFiles.transferCertificatePath;
    if (movedFiles.parentPanCardPath) studentUpdate.parentPanCardPath = movedFiles.parentPanCardPath;
    if (movedFiles.miscDoc1Path) studentUpdate.miscDoc1Path = movedFiles.miscDoc1Path;
    if (movedFiles.miscDoc2Path) studentUpdate.miscDoc2Path = movedFiles.miscDoc2Path;
    if (movedFiles.miscDoc3Path) studentUpdate.miscDoc3Path = movedFiles.miscDoc3Path;
    if (movedFiles.miscDoc4Path) studentUpdate.miscDoc4Path = movedFiles.miscDoc4Path;

    studentUpdate.recordStatus = "APPROVED";

    if (request.changeType === "DELETE_STUDENT" || proposed._editType === "DELETE_STUDENT") {
      // Update request status BEFORE deleting student so cascade-delete does not trigger P2025 rollback
      await prisma.$transaction(async (tx) => {
        await tx.studentEditRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            reviewedAt: new Date(),
          },
        });

        await tx.student.delete({
          where: { id: student.id },
        });
      });

      // Record permanent deletion audit safely to offline JSONL ledger (Student FK target no longer exists)
      await recordDeletedStudentAuditEntry({
        studentSrNumber: srNumber,
        studentName: formatStudentFullName(student.firstName, student.middleName, student.lastName),
        deletedBy: "Director (Executive Key)",
        reason: (proposed.reason as string) || "Permanent record removal via edit request",
        requestId,
      });

      revalidatePath("/directory");
      revalidatePath("/registers/data-entry");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");
      revalidatePath("/");

      return {
        success: true,
        message: `Director authorization granted: Scholar "${srNumber}" has been permanently deleted from the database.`,
      };
    }

    if (proposed._editType === "ADD_HISTORICAL_SESSION") {
      const sessionYear = proposed.sessionYear as string;
      const className = proposed.className as string;

      if (!sessionYear || !className) {
        return { success: false, error: "Missing session year or class name." };
      }

      await prisma.$transaction(async (tx) => {
        const addedSessions: { sessionYear: string; className: string }[] = [];
        if (proposed.sessionsToCreate && Array.isArray(proposed.sessionsToCreate)) {
          for (const s of proposed.sessionsToCreate as any[]) {
            addedSessions.push({ sessionYear: s.sessionYear, className: s.className });
          }
          await tx.academicSession.createMany({
            data: proposed.sessionsToCreate.map((s: any) => ({
              studentSrNumber: srNumber,
              sessionYear: s.sessionYear,
              className: s.className,
            })),
          });
        } else {
          addedSessions.push({ sessionYear, className });
          await tx.academicSession.create({
            data: {
              studentSrNumber: srNumber,
              sessionYear,
              className,
            },
          });
        }

        // Dynamic currentClass & admissionClass recalculation
        const allSessions = [
          ...student.academicSessions,
          ...addedSessions,
        ].sort((a, b) => {
          const yA = parseSessionStartYear(a.sessionYear) ?? 0;
          const yB = parseSessionStartYear(b.sessionYear) ?? 0;
          return yA - yB;
        });

        const earliest = allSessions[0];
        const latest = allSessions[allSessions.length - 1];

        const updateData: {
          admissionSession?: string;
          admissionClass?: string;
          currentClass?: string;
        } = {};

        if (earliest) {
          const currentAdmYear = parseSessionStartYear(student.admissionSession || "") ?? Infinity;
          const earliestYear = parseSessionStartYear(earliest.sessionYear) ?? Infinity;
          if (earliestYear < currentAdmYear || !student.admissionSession) {
            updateData.admissionSession = earliest.sessionYear;
            updateData.admissionClass = earliest.className;
          }
        }

        if (latest) {
          updateData.currentClass = latest.className;
        }

        if (Object.keys(updateData).length > 0) {
          await tx.student.update({
            where: { srNumber },
            data: updateData,
          });
        }

        await tx.studentEditRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            reviewedAt: new Date(),
          },
        });
      });

      await recordAuditLogAction({
        actionType: "HISTORICAL_SESSION_APPROVED",
        studentSrNumber: srNumber,
        prefix: "HSA",
        details: {
          requestId,
          sessionYear,
          className,
          generatedCount: proposed.sessionsToCreate && Array.isArray(proposed.sessionsToCreate) ? proposed.sessionsToCreate.length : 1,
          approvedBy: "Director (Executive Key)",
          timestamp: new Date().toISOString(),
        },
      });

      revalidatePath(`/students/${encodeURIComponent(srNumber)}`);
      revalidatePath(`/students/${encodeURIComponent(srNumber)}/sr-back-page`);
      revalidatePath(`/students/${encodeURIComponent(srNumber)}/transfer-certificate`);
      revalidatePath("/registers/data-entry");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");
      revalidatePath("/directory");
      revalidatePath("/");

      return {
        success: true,
        message: `Historical session ${sessionYear} (${className}) approved and added for Scholar "${srNumber}".`,
      };
    }

    if (request.changeType === "PROMOTE_BATCH" || proposed._editType === "PROMOTE_BATCH") {
      const batchPayload: ExecuteClassPromotionPayload = {
        sourceSessionYear: String(proposed.sourceSessionYear || ""),
        sourceClass: String(proposed.sourceClass || ""),
        targetSessionYear: String(proposed.targetSessionYear || ""),
        carryForwardFeeArrears: Boolean(proposed.carryForwardFeeArrears),
        decisions: Array.isArray(proposed.decisions)
          ? (proposed.decisions as ExecuteClassPromotionPayload["decisions"])
          : [],
      };

      if (!batchPayload.sourceSessionYear || !batchPayload.sourceClass || batchPayload.decisions.length === 0) {
        return { success: false, error: "Invalid staged PROMOTE_BATCH payload." };
      }

      const summary = await prisma.$transaction(async (tx) => {
        const res = await applyPromotionBatchInsideTx(tx, batchPayload);
        await tx.studentEditRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            reviewedAt: new Date(),
          },
        });
        return res;
      });

      await recordAuditLogAction({
        actionType: "PROMOTE_BATCH",
        studentSrNumber: srNumber,
        prefix: "PRM",
        details: {
          requestId,
          sourceSessionYear: batchPayload.sourceSessionYear,
          sourceClass: batchPayload.sourceClass,
          targetSessionYear: batchPayload.targetSessionYear,
          carryForwardFeeArrears: batchPayload.carryForwardFeeArrears,
          promotedCount: summary.promotedCount,
          detainedCount: summary.detainedCount,
          passedOutCount: summary.passedOutCount,
          arrearsCarriedCount: summary.arrearsCarriedCount,
          scholars: summary.affectedSrNumbers,
          approvedBy: "Director (Executive Key)",
          timestamp: new Date().toISOString(),
        },
      });

      revalidatePath("/promotions");
      revalidatePath("/directory");
      revalidatePath("/registers/data-entry");
      revalidatePath("/fees");
      revalidatePath("/tc-register");
      revalidatePath("/director-dashboard");
      revalidatePath("/approvals");
      revalidatePath("/");

      summary.affectedSrNumbers.forEach((sr) => {
        const enc = encodeURIComponent(sr);
        revalidatePath(`/students/${enc}`);
        revalidatePath(`/students/${enc}/sr-back-page`);
        revalidatePath(`/students/${enc}/report-cards/pre-primary`);
        revalidatePath(`/students/${enc}/report-cards/lower-primary`);
        revalidatePath(`/students/${enc}/report-cards/mid-levels`);
        revalidatePath(`/students/${enc}/report-cards/class-ix`);
      });

      return {
        success: true,
        message: `Promotion batch approved for ${batchPayload.sourceClass}: ${summary.promotedCount} Promoted, ${summary.detainedCount} Detained, ${summary.passedOutCount} Passed Out.`,
      };
    }

    if (request.changeType === "ISSUE_TC" || proposed._editType === "ISSUE_TC") {
      // Block duplicate TC issuance if scholar is already frozen or has an active ISSUED TC
      const activeTC = await prisma.transferCertificateRecord.findFirst({
        where: { studentSrNumber: srNumber, status: "ISSUED" },
        select: { tcNumber: true },
      });
      if (student.recordStatus === "TC_ISSUED" || activeTC) {
        return {
          success: false,
          error: `Scholar "${srNumber}" already has an active Transfer Certificate${
            activeTC ? ` (${activeTC.tcNumber})` : ""
          }.`,
        };
      }

      const leavingDate = proposed.leavingDate ? new Date(proposed.leavingDate as string) : new Date();
      if (isNaN(leavingDate.getTime())) {
        return { success: false, error: "Invalid leaving date in staged TC request." };
      }

      const leavingClass = (proposed.leavingClass as string) || student.currentClass || "Class 1";
      const reasonForLeaving = (proposed.reasonForLeaving as string) || "Parent's Request";
      const conduct = (proposed.conduct as string) || "Good";
      const promotedTo = (proposed.promotedTo as string)?.trim() || null;
      const remarks = (proposed.remarks as string)?.trim() || null;
      const issuedBy = (proposed.issuedBy as string)?.trim() || "Principal";

      // Pull live fee dues snapshot at approval time
      const liveFeeSummary = await getStudentPendingFeeSummary(srNumber);
      const proposedFeeStatus = (proposed.feeDuesStatus as string)?.trim();
      const feeDuesStatus = liveFeeSummary.hasPendingDues
        ? proposedFeeStatus && proposedFeeStatus.toUpperCase() !== "NIL"
          ? proposedFeeStatus
          : liveFeeSummary.feeDuesStatusLabel
        : proposedFeeStatus || "NIL (All Dues Cleared)";

      // Fetch ALL sessions chronologically (earliest first) for accurate admission date & class
      const allStudentSessions = await prisma.academicSession.findMany({
        where: { studentSrNumber: srNumber },
      });
      const sortedEarliestFirst = [...allStudentSessions].sort((a, b) => {
        const yA = parseSessionStartYear(a.sessionYear) ?? 0;
        const yB = parseSessionStartYear(b.sessionYear) ?? 0;
        if (yA !== yB) return yA - yB;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
      const earliestSession = sortedEarliestFirst[0];

      const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
      const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
      const studentName = formatStudentFullName(
        student.firstName,
        student.middleName,
        student.lastName
      );
      const fatherName = father ? `${father.firstName} ${father.lastName}`.trim() : "—";
      const motherName = mother ? `${mother.firstName} ${mother.lastName}`.trim() : null;

      const admissionDate =
        student.admissionDate || (earliestSession ? new Date(earliestSession.createdAt) : null);
      const admissionClass = student.admissionClass || earliestSession?.className || null;

      const admYear = admissionDate ? admissionDate.getFullYear() : leavingDate.getFullYear();
      const leavYear = leavingDate.getFullYear();
      const diffYears = Math.max(0, leavYear - admYear);
      const yearsStudied =
        (proposed.yearsStudied as string) ||
        `${admYear} – ${leavYear} (${diffYears} ${diffYears === 1 ? "Year" : "Years"})`;

      // Only respect explicitly requested customTcNumber (never stale auto-generated count()+1 from legacy requests)
      const requestedCustomTc = (proposed.customTcNumber as string)?.trim() || undefined;
      const traceCode = `TC-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

      const issuedTC = await prisma.$transaction(async (tx) => {
        let finalTcNumber = requestedCustomTc;

        if (finalTcNumber) {
          const collision = await tx.transferCertificateRecord.findUnique({
            where: { tcNumber: finalTcNumber },
          });
          if (collision) {
            if (collision.studentSrNumber !== srNumber) {
              throw new Error(
                `TC Number "${finalTcNumber}" belongs to another scholar (${collision.studentSrNumber}). Cross-student overwrite blocked.`
              );
            }
            throw new Error(
              `TC Number "${finalTcNumber}" already exists in the archive (status: ${collision.status}).`
            );
          }
        } else {
          // Atomically generate next sequential TC/<YEAR>/<NNN> from highest existing suffix
          const prefix = `TC/${leavYear}/`;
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

        const createdTC = await tx.transferCertificateRecord.create({
          data: {
            studentSrNumber: srNumber,
            tcNumber: finalTcNumber,
            studentName,
            fatherName,
            motherName,
            admissionClass,
            leavingClass,
            admissionDate,
            leavingDate,
            yearsStudied,
            issuedBy,
            reasonForLeaving,
            conduct,
            promotedTo,
            feeDuesStatus,
            remarks,
            traceCode,
            status: "ISSUED",
          },
        });

        // Freeze student record
        await tx.student.update({
          where: { srNumber },
          data: { recordStatus: "TC_ISSUED" },
        });

        // Mark edit request as APPROVED
        await tx.studentEditRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            reviewedAt: new Date(),
          },
        });

        return createdTC;
      });

      // Record AuditLog OUTSIDE transaction with IDENTICAL traceCode
      await recordAuditLogAction({
        actionType: "ISSUE_TC",
        studentSrNumber: srNumber,
        traceCode: issuedTC.traceCode,
        details: {
          requestId,
          tcNumber: issuedTC.tcNumber,
          studentName,
          fatherName,
          leavingClass,
          leavingDate: leavingDate.toISOString(),
          promotedTo: promotedTo || "—",
          conduct,
          reasonForLeaving,
          feeDuesStatus,
          pendingFeeAmountAtApproval: liveFeeSummary.totalPendingBalance,
          issuedBy,
          traceCode: issuedTC.traceCode,
          status: "TC_ISSUED_FROZEN",
          approvedBy: "Director (Executive Key)",
          timestamp: new Date().toISOString(),
        },
      });

      revalidatePath(`/students/${encodeURIComponent(srNumber)}`);
      revalidatePath(`/students/${encodeURIComponent(srNumber)}/transfer-certificate`);
      revalidatePath("/tc-register");
      revalidatePath("/fees");
      revalidatePath("/directory");
      revalidatePath("/registers/data-entry");
      revalidatePath("/approvals");
      revalidatePath("/director-dashboard");
      revalidatePath("/");

      return {
        success: true,
        message: `Transfer Certificate ${issuedTC.tcNumber} approved & issued for Scholar "${srNumber}". Student record is now frozen in TC Register.`,
      };
    }

    if (student.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error: `Scholar "${srNumber}" is permanently frozen (TC Issued) and cannot have demographic edits approved.`,
      };
    }

    await prisma.$transaction(async (tx) => {
      // 1. Update live Student record
      await tx.student.update({
        where: { srNumber },
        data: studentUpdate,
      });

      // 2. Update or Upsert Father if fields provided
      const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
      const effectiveFatherAddress = (proposed.permanentAddress || proposed.currentAddress || proposed.address) as string;
      if (father) {
        const fatherName = proposed.fatherName ? (proposed.fatherName as string) : undefined;
        await tx.parent.update({
          where: { id: father.id },
          data: {
            relationType: "Father",
            firstName: fatherName ? (fatherName.split(" ")[0] || father.firstName) : father.firstName,
            lastName: fatherName ? (fatherName.split(" ").slice(1).join(" ") || father.lastName) : father.lastName,
            phoneNumber: (proposed.fatherPhone as string) || father.phoneNumber,
            occupation: (proposed.fatherOccupation as string) || father.occupation,
            educationQualification: (proposed.fatherEducation as string) || father.educationQualification,
            annualIncome: proposed.fatherIncome ? (isNaN(parseFloat(String(proposed.fatherIncome))) ? null : parseFloat(String(proposed.fatherIncome))) : father.annualIncome,
            address: effectiveFatherAddress || father.address,
            aadharNumber: encryptedFatherAadhar !== undefined ? encryptedFatherAadhar : father.aadharNumber,
            panNumber: encryptedParentPan !== undefined ? encryptedParentPan : father.panNumber,
            panCardPath: movedFiles.parentPanCardPath || father.panCardPath,
            fatherPhotoPath: movedFiles.fatherPhotoPath || father.fatherPhotoPath,
            parentPhotoPath: movedFiles.fatherPhotoPath || father.parentPhotoPath,
          },
        });
      } else if (proposed.fatherName || proposed.fatherPhone || proposed.fatherAadhar) {
        const fatherName = (proposed.fatherName as string) || "Father";
        await tx.parent.create({
          data: {
            studentSrNumber: srNumber,
            relationType: "Father",
            firstName: fatherName.split(" ")[0] || "Father",
            lastName: fatherName.split(" ").slice(1).join(" ") || "",
            phoneNumber: (proposed.fatherPhone as string) || "",
            occupation: (proposed.fatherOccupation as string) || "",
            educationQualification: (proposed.fatherEducation as string) || "",
            annualIncome: proposed.fatherIncome ? (isNaN(parseFloat(String(proposed.fatherIncome))) ? null : parseFloat(String(proposed.fatherIncome))) : null,
            address: effectiveFatherAddress || "",
            aadharNumber: encryptedFatherAadhar || null,
            panNumber: encryptedParentPan || null,
            panCardPath: movedFiles.parentPanCardPath || null,
            fatherPhotoPath: movedFiles.fatherPhotoPath || null,
            parentPhotoPath: movedFiles.fatherPhotoPath || null,
          },
        });
      }

      // 3. Update or Upsert Mother if fields provided
      const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
      const effectiveMotherAddress = (proposed.permanentAddress || proposed.currentAddress || proposed.address) as string;
      if (mother) {
        const motherName = proposed.motherName ? (proposed.motherName as string) : undefined;
        await tx.parent.update({
          where: { id: mother.id },
          data: {
            relationType: "Mother",
            firstName: motherName ? (motherName.split(" ")[0] || mother.firstName) : mother.firstName,
            lastName: motherName ? (motherName.split(" ").slice(1).join(" ") || mother.lastName) : mother.lastName,
            phoneNumber: (proposed.motherPhone as string) || mother.phoneNumber,
            occupation: (proposed.motherOccupation as string) || mother.occupation,
            educationQualification: (proposed.motherEducation as string) || mother.educationQualification,
            annualIncome: proposed.motherIncome ? (isNaN(parseFloat(String(proposed.motherIncome))) ? null : parseFloat(String(proposed.motherIncome))) : mother.annualIncome,
            address: effectiveMotherAddress || mother.address,
            aadharNumber: encryptedMotherAadhar !== undefined ? encryptedMotherAadhar : mother.aadharNumber,
            panNumber: encryptedParentPan !== undefined ? encryptedParentPan : mother.panNumber,
            panCardPath: movedFiles.parentPanCardPath || mother.panCardPath,
            motherPhotoPath: movedFiles.motherPhotoPath || mother.motherPhotoPath,
            parentPhotoPath: movedFiles.motherPhotoPath || mother.parentPhotoPath,
          },
        });
      } else if (proposed.motherName || proposed.motherPhone || proposed.motherAadhar) {
        const motherName = (proposed.motherName as string) || "Mother";
        await tx.parent.create({
          data: {
            studentSrNumber: srNumber,
            relationType: "Mother",
            firstName: motherName.split(" ")[0] || "Mother",
            lastName: motherName.split(" ").slice(1).join(" ") || "",
            phoneNumber: (proposed.motherPhone as string) || "",
            occupation: (proposed.motherOccupation as string) || "",
            educationQualification: (proposed.motherEducation as string) || "",
            annualIncome: proposed.motherIncome ? (isNaN(parseFloat(String(proposed.motherIncome))) ? null : parseFloat(String(proposed.motherIncome))) : null,
            address: effectiveMotherAddress || "",
            aadharNumber: encryptedMotherAadhar || null,
            panNumber: encryptedParentPan || null,
            panCardPath: movedFiles.parentPanCardPath || null,
            motherPhotoPath: movedFiles.motherPhotoPath || null,
            parentPhotoPath: movedFiles.motherPhotoPath || null,
          },
        });
      }

      // 4. Update Academic Session if class/session provided
      if (proposed.className || proposed.sessionYear) {
        const cls = (proposed.className as string) || (proposed.currentClass as string) || student.currentClass || "Nursery - PP3";
        const yr = (proposed.sessionYear as string) || "2026-2027";
        const latestSession = student.academicSessions[0];
        if (latestSession) {
          await tx.academicSession.update({
            where: { id: latestSession.id },
            data: {
              className: cls,
              sessionYear: yr,
            },
          });
        } else {
          await tx.academicSession.create({
            data: {
              studentSrNumber: srNumber,
              className: cls,
              sessionYear: yr,
            },
          });
        }
      }

      // 5. Mark request as APPROVED
      await tx.studentEditRequest.update({
        where: { id: requestId },
        data: {
          status: "APPROVED",
          reviewedAt: new Date(),
        },
      });
    });

    const approvedFullName = formatStudentFullName(
      (proposed.firstName as string) || student.firstName,
      proposed.middleName !== undefined
        ? (proposed.middleName as string | null)
        : student.middleName,
      (proposed.lastName as string) || student.lastName
    );

    // Record audit log
    await recordAuditLogAction({
      actionType: "EDIT_REQUEST_APPROVED",
      studentSrNumber: srNumber,
      prefix: "EAPR",
      details: {
        requestId,
        studentSrNumber: srNumber,
        fullName: approvedFullName,
        approvedBy: "Director (Executive Key)",
        timestamp: new Date().toISOString(),
      },
    });

    revalidatePath(`/students/${encodeURIComponent(srNumber)}`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/sr-front-page`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/sr-back-page`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/report-cards/pre-primary`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/report-cards/lower-primary`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/report-cards/mid-levels`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/report-cards/class-ix`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/transfer-certificate`);
    revalidatePath(`/students/${encodeURIComponent(srNumber)}/id-card`);
    revalidatePath("/directory");
    revalidatePath("/director-dashboard");
    revalidatePath("/approvals");
    revalidatePath("/registers/data-entry");
    revalidatePath("/");

    return {
      success: true,
      message: `Edit request for Scholar "${srNumber}" has been approved and applied to the live record.`,
    };
  } catch (error: unknown) {
    console.error("Failed to approve edit request:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to approve edit request.",
    };
  }
}

/**
 * Rejects a staged edit request:
 *   1. Delete temp files from storage/enclosures/temp/
 *   2. Set status = "REJECTED" and rejectionReason
 *   3. Record audit log
 */
export async function rejectEditRequest(requestId: string, reason?: string) {
  try {
    const isAuthorized = await verifyDirectorSession();
    if (!isAuthorized) {
      return {
        success: false,
        error: "Unauthorized. Valid Director session required to reject edit requests.",
      };
    }

    const request = await prisma.studentEditRequest.findUnique({
      where: { id: requestId },
      include: { student: true },
    });

    if (!request) {
      return { success: false, error: "Edit request not found." };
    }

    if (request.status !== "PENDING") {
      return { success: false, error: `Edit request has already been ${request.status.toLowerCase()}.` };
    }

    let proposed: Record<string, unknown> = {};
    try {
      proposed = JSON.parse(request.proposedData);
    } catch {}

    // Clean up temp files
    let attachedFiles: { fieldName: string; tempPath: string }[] = [];
    if (request.attachedFiles) {
      try {
        attachedFiles = JSON.parse(request.attachedFiles);
      } catch {
        attachedFiles = [];
      }
    }

    for (const af of attachedFiles) {
      await deleteTempFile(af.tempPath);
    }

    // Mark as REJECTED and restore student status if this was a deletion request
    await prisma.$transaction(async (tx) => {
      await tx.studentEditRequest.update({
        where: { id: requestId },
        data: {
          status: "REJECTED",
          rejectionReason: reason || "Rejected by Director",
          reviewedAt: new Date(),
        },
      });

      if (
        (request.changeType === "DELETE_STUDENT" || proposed._editType === "DELETE_STUDENT") &&
        request.student?.recordStatus === "PENDING_DELETION"
      ) {
        await tx.student.update({
          where: { id: request.student.id },
          data: { recordStatus: "APPROVED" },
        });
      }
    });

    // Record audit log
    await recordAuditLogAction({
      actionType: "EDIT_REQUEST_REJECTED",
      studentSrNumber: request.studentSrNumber,
      prefix: "EREJ",
      details: {
        requestId,
        studentSrNumber: request.studentSrNumber,
        fullName: formatStudentFullName(
          request.student.firstName,
          request.student.middleName,
          request.student.lastName
        ),
        rejectedBy: "Director (Executive Key)",
        reason: reason || "No reason provided",
        timestamp: new Date().toISOString(),
      },
    });

    revalidatePath(`/students/${encodeURIComponent(request.studentSrNumber)}`);
    revalidatePath("/tc-register");
    revalidatePath("/director-dashboard");
    revalidatePath("/approvals");
    revalidatePath("/directory");
    revalidatePath("/");

    return {
      success: true,
      message: `Edit request for Scholar "${request.studentSrNumber}" has been rejected.`,
    };
  } catch (error: unknown) {
    console.error("Failed to reject edit request:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to reject edit request.",
    };
  }
}

// ========================================================
// FILE UTILITY HELPERS
// ========================================================

/** Move a file from storage/enclosures/temp/ to storage/enclosures/ (production). */
async function moveFileToProduction(tempFilename: string): Promise<string> {
  return moveTempEnclosureToProduction(tempFilename);
}

/** Delete a temp file from storage/enclosures/temp/. */
async function deleteTempFile(tempFilename: string): Promise<void> {
  return deleteTempEnclosure(tempFilename);
}
