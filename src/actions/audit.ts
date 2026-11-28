"use server";

import prisma from "@/lib/prisma";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { revalidatePath } from "next/cache";
import { getReceiptTraceCode } from "@/lib/feeLedger";

/**
 * Generates an authentic, cryptographically random 8-character hex trace code
 * Format: `<PREFIX>-<8_HEX_CHARS>` (e.g., 'TC-8F92A1B3' or 'PRNT-4C29F01A')
 */
export async function generateTraceCode(prefix: string = "TC"): Promise<string> {
  const cleanPrefix = prefix.trim().toUpperCase() || "LOG";
  const hex = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `${cleanPrefix}-${hex}`;
}

export type RecordAuditParams = {
  actionType:
    | "PRINT_TC"
    | "PRINT_REPORT_CARD"
    | "PRINT_SR_FRONT"
    | "PRINT_SR_BACK"
    | "PRINT_ID_CARD"
    | "EDIT_MARK"
    | "EDIT_DEMOGRAPHICS"
    | "DIRECTOR_APPROVAL"
    | "DIRECTOR_REJECTION"
    | string;
  studentSrNumber: string;
  details?: Record<string, unknown> | string;
  prefix?: string;
  traceCode?: string;
};

export type AuditLogItem = {
  id: string;
  actionType: string;
  studentSrNumber: string;
  traceCode: string;
  details: string | null;
  timestamp: Date;
  student?: {
    firstName: string;
    middleName?: string | null;
    lastName: string;
    srNumber: string;
  };
};

/**
 * Records an enterprise audit log entry in the permanent SQLite database.
 */
export async function recordAuditLogAction(params: RecordAuditParams) {
  try {
    const { actionType, studentSrNumber, details, prefix = "LOG" } = params;

    if (!studentSrNumber) {
      return { success: false, error: "Scholar Register Number is required." };
    }

    const cleanSrNumber = studentSrNumber.trim().toUpperCase();

    // Verify student exists before writing audit log
    const student = await prisma.student.findUnique({
      where: { srNumber: cleanSrNumber },
      select: { srNumber: true },
    });

    if (!student) {
      return { success: false, error: `Student with S.R. No "${cleanSrNumber}" not found.` };
    }

    // Determine or generate unique trace code
    let finalTraceCode = params.traceCode;
    if (finalTraceCode) {
      const existing = await prisma.auditLog.findUnique({
        where: { traceCode: finalTraceCode },
      });
      if (existing) {
        finalTraceCode = `${finalTraceCode}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      }
    } else {
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 5) {
        attempts++;
        finalTraceCode = await generateTraceCode(prefix);
        const existing = await prisma.auditLog.findUnique({
          where: { traceCode: finalTraceCode },
        });
        if (!existing) {
          isUnique = true;
        }
      }
    }

    const serializedDetails =
      typeof details === "string" ? details : details ? JSON.stringify(details) : null;

    const logEntry = await prisma.auditLog.create({
      data: {
        actionType,
        studentSrNumber: cleanSrNumber,
        traceCode: finalTraceCode!,
        details: serializedDetails,
      },
    });

    try {
      revalidatePath(`/students/${encodeURIComponent(cleanSrNumber)}`);
      revalidatePath("/director-dashboard");
    } catch {
      // Safe outside Next.js request context (e.g. CLI or test environment)
    }

    return {
      success: true,
      data: {
        id: logEntry.id,
        traceCode: logEntry.traceCode,
        actionType: logEntry.actionType,
        timestamp: logEntry.timestamp,
      },
    };
  } catch (error: unknown) {
    console.error("Failed to record audit log:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to record audit event.",
    };
  }
}

/**
 * Retrieves the complete audit history for a specific student.
 */
export async function getStudentAuditLogs(srNumber: string): Promise<AuditLogItem[]> {
  try {
    if (!srNumber) return [];

    const cleanSrNumber = srNumber.trim().toUpperCase();
    const logs = await prisma.auditLog.findMany({
      where: { studentSrNumber: cleanSrNumber },
      orderBy: { timestamp: "desc" },
      take: 100,
    });

    return logs;
  } catch (err) {
    console.error(`Error fetching audit logs for ${srNumber}:`, err);
    return [];
  }
}

/**
 * Retrieves recent school-wide audit events for the Director Governance dashboard.
 */
export async function getRecentAuditLedger(limit: number = 50): Promise<AuditLogItem[]> {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { timestamp: "desc" },
      take: limit,
      include: {
        student: {
          select: {
            firstName: true,
            middleName: true,
            lastName: true,
            srNumber: true,
          },
        },
      },
    });

    return logs;
  } catch (err) {
    console.error("Error fetching recent audit ledger:", err);
    return [];
  }
}

/**
 * Retrieves a single audit log by its unique trace code for public document verification.
 * Also resolves fee receipts whether looked up by Trace ID (FEE-YYYY-NNNN) or Receipt # (TH/FEE/YYYY/NNNN).
 */
export async function getAuditLogByTraceCode(traceCode: string) {
  try {
    if (!traceCode || typeof traceCode !== "string") {
      return null;
    }

    const cleanCode = traceCode.trim().toUpperCase();
    const studentInclude = {
      student: {
        include: {
          parents: true,
          academicSessions: {
            orderBy: { createdAt: "desc" as const },
            take: 1,
          },
        },
      },
    };

    // 1. Direct lookup by AuditLog.traceCode
    const log = await prisma.auditLog.findUnique({
      where: { traceCode: cleanCode },
      include: studentInclude,
    });
    if (log) {
      // Check if this trace code corresponds to an official TransferCertificateRecord (including CANCELLED status)
      const matchingTC = await prisma.transferCertificateRecord.findFirst({
        where: {
          OR: [{ traceCode: log.traceCode }, { traceCode: cleanCode }],
        },
        select: {
          id: true,
          tcNumber: true,
          status: true,
          cancelledAt: true,
          cancelReason: true,
          leavingClass: true,
          leavingDate: true,
          conduct: true,
          promotedTo: true,
          feeDuesStatus: true,
          reasonForLeaving: true,
          issuedBy: true,
        },
      });
      return {
        ...log,
        tcRecordStatus: matchingTC ?? null,
      };
    }

    // 2. Fallback: Match TransferCertificateRecord by traceCode OR tcNumber (e.g., "TC/2026/001")
    const tcRecord = await prisma.transferCertificateRecord.findFirst({
      where: {
        OR: [{ traceCode: cleanCode }, { tcNumber: cleanCode }],
      },
      include: studentInclude,
    });
    if (tcRecord) {
      return {
        id: tcRecord.id,
        actionType: tcRecord.status === "CANCELLED" ? "TC_CANCELLED" : "ISSUE_TC",
        studentSrNumber: tcRecord.studentSrNumber,
        traceCode: tcRecord.traceCode,
        details: JSON.stringify({
          tcNumber: tcRecord.tcNumber,
          studentName: tcRecord.studentName,
          fatherName: tcRecord.fatherName,
          leavingClass: tcRecord.leavingClass,
          leavingDate: tcRecord.leavingDate.toISOString(),
          yearsStudied: tcRecord.yearsStudied,
          conduct: tcRecord.conduct,
          promotedTo: tcRecord.promotedTo || "—",
          feeDuesStatus: tcRecord.feeDuesStatus || "NIL",
          reasonForLeaving: tcRecord.reasonForLeaving || "—",
          issuedBy: tcRecord.issuedBy,
          status: tcRecord.status,
          cancelReason: tcRecord.cancelReason,
        }),
        timestamp: tcRecord.issueDate,
        student: tcRecord.student,
        tcRecordStatus: {
          id: tcRecord.id,
          tcNumber: tcRecord.tcNumber,
          status: tcRecord.status,
          cancelledAt: tcRecord.cancelledAt,
          cancelReason: tcRecord.cancelReason,
          leavingClass: tcRecord.leavingClass,
          leavingDate: tcRecord.leavingDate,
          conduct: tcRecord.conduct,
          promotedTo: tcRecord.promotedTo,
          feeDuesStatus: tcRecord.feeDuesStatus,
          reasonForLeaving: tcRecord.reasonForLeaving,
          issuedBy: tcRecord.issuedBy,
        },
      };
    }

    // 3. Fallback: Fee receipt normalized trace code (e.g. user entered "TH/FEE/2026/0001")
    const normalizedFeeTrace = getReceiptTraceCode(cleanCode);
    if (normalizedFeeTrace !== cleanCode) {
      const feeTraceLog = await prisma.auditLog.findUnique({
        where: { traceCode: normalizedFeeTrace },
        include: studentInclude,
      });
      if (feeTraceLog) {
        return {
          ...feeTraceLog,
          tcRecordStatus: null,
        };
      }
    }

    // 4. Fallback: Match directly against FeePayment.receiptNumber (supports legacy receipts too)
    const feePayment = await prisma.feePayment.findUnique({
      where: { receiptNumber: cleanCode },
      include: {
        feeProfile: {
          include: studentInclude,
        },
      },
    });
    if (feePayment) {
      return {
        id: feePayment.id,
        actionType: "FEE_PAYMENT",
        studentSrNumber: feePayment.studentSrNumber,
        traceCode: getReceiptTraceCode(feePayment.receiptNumber),
        details: JSON.stringify({
          receiptNumber: feePayment.receiptNumber,
          sessionYear: feePayment.sessionYear,
          className: feePayment.className,
          monthCovered: feePayment.monthCovered,
          installmentNumber: feePayment.installmentNumber,
          installmentPaid: feePayment.installmentPaid,
          lateFeeFine: feePayment.lateFeeFine,
          totalPaid: feePayment.totalPaid,
          modeOfPayment: feePayment.modeOfPayment,
          paymentReceivedBy: feePayment.paymentReceivedBy,
          status: feePayment.status,
          concessionSnapshot: feePayment.concessionSnapshot,
          voidReason: feePayment.voidReason,
        }),
        timestamp: feePayment.paymentDate,
        student: feePayment.feeProfile.student,
        tcRecordStatus: null,
      };
    }

    return null;
  } catch (err) {
    console.error(`Error verifying trace code ${traceCode}:`, err);
    return null;
  }
}

/**
 * Persists an immutable offline audit record for permanently deleted students
 * in `storage/deletion-audit.jsonl` (safe after cascade deletion removes the Student FK target).
 */
export async function recordDeletedStudentAuditEntry(params: {
  studentSrNumber: string;
  studentName?: string;
  deletedBy: string;
  reason?: string;
  requestId?: string;
}): Promise<{ success: boolean; traceCode: string }> {
  const traceCode = await generateTraceCode("DEL");
  const entry = {
    traceCode,
    actionType: "STUDENT_DELETED",
    studentSrNumber: params.studentSrNumber.trim().toUpperCase(),
    studentName: params.studentName || null,
    deletedBy: params.deletedBy,
    reason: params.reason || "Permanent record removal",
    requestId: params.requestId || null,
    timestamp: new Date().toISOString(),
  };

  try {
    const storageDir = path.join(process.cwd(), "storage");
    await fs.mkdir(storageDir, { recursive: true });
    await fs.appendFile(
      path.join(storageDir, "deletion-audit.jsonl"),
      JSON.stringify(entry) + "\n",
      "utf8"
    );
  } catch (err) {
    console.error("Failed to write deletion audit log entry:", err);
  }

  return { success: true, traceCode };
}
