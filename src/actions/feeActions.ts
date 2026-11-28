"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { recordAuditLogAction } from "./audit";
import { verifyDirectorSession } from "./auth";
import {
  roundCurrency,
  computeNetMonthlyFee,
  computeLateFineForMonthPure,
  computeFeeProfileLedger,
  parseMonthLabel,
  getDueDateForMonth,
  getCurrentMonthLabel,
  getReceiptTraceCode,
  isPaymentCountedAsValid,
  formatINR,
  DEFAULT_SCHOOL_FEE_SETTINGS,
  type SchoolFeeSettingsConfig,
  type FeeProfileLedgerSummary,
} from "@/lib/feeLedger";
import { normalizeSessionYear, parseSessionStartYear } from "@/lib/classHierarchy";
import { formatStudentFullName } from "@/lib/studentName";

const FROZEN_STUDENT_STATUSES = new Set(["TC_ISSUED", "REJECTED", "PASSED_OUT"]);
const VALID_PAYMENT_MODES = new Set(["CASH", "UPI", "CHEQUE", "BANK_TRANSFER"]);
const VALID_PAYMENT_STATUSES = new Set(["PAID", "PENDING_CLEARANCE", "BOUNCED", "VOIDED"]);

// ─────────────────────────────────────────────────────
// SCHOOL SETTINGS ACTIONS
// ─────────────────────────────────────────────────────

export async function getSchoolSettingsAction(): Promise<SchoolFeeSettingsConfig> {
  try {
    const row = await prisma.schoolSettings.findUnique({ where: { id: 1 } });
    if (row) {
      return {
        activeSessionYear: normalizeSessionYear(row.activeSessionYear),
        feeDueDayOfMonth: row.feeDueDayOfMonth,
        feeDueFollowingMonth: row.feeDueFollowingMonth,
        defaultLateFinePerDay: row.defaultLateFinePerDay,
      };
    }

    const created = await prisma.schoolSettings.upsert({
      where: { id: 1 },
      update: {},
      create: {
        id: 1,
        activeSessionYear: DEFAULT_SCHOOL_FEE_SETTINGS.activeSessionYear,
        feeDueDayOfMonth: DEFAULT_SCHOOL_FEE_SETTINGS.feeDueDayOfMonth,
        feeDueFollowingMonth: DEFAULT_SCHOOL_FEE_SETTINGS.feeDueFollowingMonth,
        defaultLateFinePerDay: DEFAULT_SCHOOL_FEE_SETTINGS.defaultLateFinePerDay,
      },
    });

    return {
      activeSessionYear: normalizeSessionYear(created.activeSessionYear),
      feeDueDayOfMonth: created.feeDueDayOfMonth,
      feeDueFollowingMonth: created.feeDueFollowingMonth,
      defaultLateFinePerDay: created.defaultLateFinePerDay,
    };
  } catch (err) {
    console.warn("Falling back to default school settings:", err);
    return DEFAULT_SCHOOL_FEE_SETTINGS;
  }
}

export interface UpdateSchoolSettingsPayload {
  activeSessionYear: string;
  feeDueDayOfMonth: number;
  feeDueFollowingMonth: boolean;
  defaultLateFinePerDay: number;
}

export async function updateSchoolSettingsAction(payload: UpdateSchoolSettingsPayload) {
  try {
    const isDirector = await verifyDirectorSession();
    if (!isDirector) {
      return {
        success: false,
        error: "Unauthorized. Director Master Key login is required to update school fee settings.",
      };
    }

    const sessionYear = normalizeSessionYear(payload.activeSessionYear);
    if (!parseSessionStartYear(sessionYear)) {
      return { success: false, error: "Invalid academic session year format (expected e.g. 2026-2027)." };
    }

    const dueDay = Math.floor(Number(payload.feeDueDayOfMonth));
    if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31) {
      return { success: false, error: "Fee due day of month must be between 1 and 31." };
    }

    const lateFinePerDay = roundCurrency(Number(payload.defaultLateFinePerDay));
    if (!Number.isFinite(lateFinePerDay) || lateFinePerDay < 0) {
      return { success: false, error: "Default late fine per day cannot be negative." };
    }

    const updated = await prisma.schoolSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        activeSessionYear: sessionYear,
        feeDueDayOfMonth: dueDay,
        feeDueFollowingMonth: Boolean(payload.feeDueFollowingMonth),
        defaultLateFinePerDay: lateFinePerDay,
      },
      update: {
        activeSessionYear: sessionYear,
        feeDueDayOfMonth: dueDay,
        feeDueFollowingMonth: Boolean(payload.feeDueFollowingMonth),
        defaultLateFinePerDay: lateFinePerDay,
      },
    });

    try {
      revalidatePath("/fees");
      revalidatePath("/");
    } catch {
      // Safe outside Next.js request context
    }

    return {
      success: true,
      settings: {
        activeSessionYear: updated.activeSessionYear,
        feeDueDayOfMonth: updated.feeDueDayOfMonth,
        feeDueFollowingMonth: updated.feeDueFollowingMonth,
        defaultLateFinePerDay: updated.defaultLateFinePerDay,
      },
    };
  } catch (error) {
    console.error("Failed to update school settings:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save school fee settings.",
    };
  }
}

// ─────────────────────────────────────────────────────
// BACKWARD-COMPATIBLE LATE FINE SERVER ACTION
// ─────────────────────────────────────────────────────

export async function computeLateFineForMonth(
  monthLabel: string,
  lateFeeRate: number,
  alreadyPaid: boolean
): Promise<{ isOverdue: boolean; fineAmount: number }> {
  const settings = await getSchoolSettingsAction();
  const res = computeLateFineForMonthPure({
    monthLabel,
    lateFeeRatePerMonth: lateFeeRate,
    isFullyPaid: alreadyPaid,
    settings,
  });
  return { isOverdue: res.isOverdue, fineAmount: res.fineAmount };
}

// ─────────────────────────────────────────────────────
// REUSABLE LIVE PENDING FEE SUMMARY (For TC Issuance & Profile)
// ─────────────────────────────────────────────────────

export interface StudentPendingFeeSummary {
  studentSrNumber: string;
  hasFeeProfile: boolean;
  totalPendingBalance: number;
  totalAnnualPendingBalance: number;
  totalCollected: number;
  totalSuggestedLateFine: number;
  overdueMonthsCount: number;
  overdueMonthLabels: string[];
  hasPendingDues: boolean;
  feeDuesStatusLabel: string; // "NIL" or "PENDING ₹X,XXX (N overdue)"
  activeSessionYear: string | null;
}

export async function getStudentPendingFeeSummary(
  studentSrNumber: string
): Promise<StudentPendingFeeSummary> {
  const srUpper = studentSrNumber.trim().toUpperCase();
  const settings = await getSchoolSettingsAction();

  const profiles = await prisma.studentFeeProfile.findMany({
    where: { studentSrNumber: srUpper },
    include: {
      payments: { orderBy: { paymentDate: "desc" } },
    },
    orderBy: [{ sessionYear: "desc" }, { createdAt: "desc" }],
  });

  if (profiles.length === 0) {
    return {
      studentSrNumber: srUpper,
      hasFeeProfile: false,
      totalPendingBalance: 0,
      totalAnnualPendingBalance: 0,
      totalCollected: 0,
      totalSuggestedLateFine: 0,
      overdueMonthsCount: 0,
      overdueMonthLabels: [],
      hasPendingDues: false,
      feeDuesStatusLabel: "NIL",
      activeSessionYear: null,
    };
  }

  let totalPendingBalance = 0;
  let totalAnnualPendingBalance = 0;
  let totalCollected = 0;
  let totalSuggestedLateFine = 0;
  const overdueMonthLabels: string[] = [];

  for (const profile of profiles) {
    const ledger = computeFeeProfileLedger(profile, profile.payments, settings);
    totalPendingBalance = roundCurrency(totalPendingBalance + ledger.totalPendingBalance);
    totalAnnualPendingBalance = roundCurrency(totalAnnualPendingBalance + ledger.annualPendingBalance);
    totalCollected = roundCurrency(totalCollected + ledger.totalCollected);
    totalSuggestedLateFine = roundCurrency(totalSuggestedLateFine + ledger.totalSuggestedLateFine);
    for (const om of ledger.overdueMonths) {
      overdueMonthLabels.push(om.monthLabel);
    }
  }

  const hasPendingDues = totalPendingBalance > 0.005;
  const feeDuesStatusLabel = hasPendingDues
    ? `PENDING ${formatINR(totalPendingBalance)}${
        overdueMonthLabels.length > 0 ? ` (${overdueMonthLabels.length} overdue)` : ""
      }`
    : "NIL";

  return {
    studentSrNumber: srUpper,
    hasFeeProfile: true,
    totalPendingBalance,
    totalAnnualPendingBalance,
    totalCollected,
    totalSuggestedLateFine,
    overdueMonthsCount: overdueMonthLabels.length,
    overdueMonthLabels,
    hasPendingDues,
    feeDuesStatusLabel,
    activeSessionYear: profiles[0]?.sessionYear ?? null,
  };
}

// ─────────────────────────────────────────────────────
// GET STUDENT FEE OVERVIEW (Single Student)
// ─────────────────────────────────────────────────────

export async function getStudentFeeOverview(studentSrNumber: string, sessionYear?: string) {
  try {
    const srUpper = studentSrNumber.trim().toUpperCase();
    const settings = await getSchoolSettingsAction();

    const profile = await prisma.studentFeeProfile.findFirst({
      where: sessionYear
        ? { studentSrNumber: srUpper, sessionYear: normalizeSessionYear(sessionYear) }
        : { studentSrNumber: srUpper },
      orderBy: [{ sessionYear: "desc" }, { createdAt: "desc" }],
      include: {
        payments: { orderBy: [{ paymentDate: "desc" }, { installmentNumber: "desc" }] },
        student: {
          select: {
            firstName: true,
            middleName: true,
            lastName: true,
            srNumber: true,
            recordStatus: true,
          },
        },
      },
    });

    if (!profile) return { success: true, profile: null };

    const ledger = computeFeeProfileLedger(profile, profile.payments, settings);

    return {
      success: true,
      profile: {
        ...profile,
        totalPaid: ledger.totalCollected,
        paidMonths: ledger.paidMonthsList,
        currentMonthLabel: ledger.currentMonthLabel,
        currentMonthPaid: ledger.currentMonthPaid,
        isOverdueNow: ledger.isOverdueNow,
        suggestedLateFine: ledger.totalSuggestedLateFine,
        ledger,
      },
    };
  } catch (error) {
    console.error("Failed to get fee overview:", error);
    return {
      success: false,
      profile: null,
      error: error instanceof Error ? error.message : "Failed to load fee data.",
    };
  }
}

// ─────────────────────────────────────────────────────
// UPSERT STUDENT FEE PROFILE
// ─────────────────────────────────────────────────────

export interface UpsertFeeProfilePayload {
  studentSrNumber: string;
  sessionYear: string;
  className: string;
  baseMonthlyFee: number;
  openingArrears?: number;
  lateFeeRatePerMonth?: number;
  transportFee?: number;
  examFee?: number;
  otherCharges?: number;
  hasConcession: boolean;
  concessionType?: string;
  concessionPercentage?: number;
  concessionAmount?: number;
  concessionReason?: string;
  feeRemarks?: string;
}

export async function upsertStudentFeeProfile(payload: UpsertFeeProfilePayload) {
  try {
    const srUpper = payload.studentSrNumber?.trim().toUpperCase();
    if (!srUpper) {
      return { success: false, error: "Student SR Number is required." };
    }

    const sessionYear = normalizeSessionYear(payload.sessionYear);
    const baseMonthlyFee = roundCurrency(Number(payload.baseMonthlyFee));
    const openingArrears = roundCurrency(Number(payload.openingArrears ?? 0));
    const lateFeeRatePerMonth = roundCurrency(Number(payload.lateFeeRatePerMonth ?? 100));
    const transportFee = roundCurrency(Number(payload.transportFee ?? 0));
    const examFee = roundCurrency(Number(payload.examFee ?? 0));
    const otherCharges = roundCurrency(Number(payload.otherCharges ?? 0));

    if (!Number.isFinite(baseMonthlyFee) || baseMonthlyFee < 0) {
      return { success: false, error: "Base monthly fee must be a non-negative number." };
    }
    if (!Number.isFinite(openingArrears) || openingArrears < 0) {
      return { success: false, error: "Opening arrears cannot be negative." };
    }
    if (!Number.isFinite(lateFeeRatePerMonth) || lateFeeRatePerMonth < 0) {
      return { success: false, error: "Late fee rate cannot be negative." };
    }
    if (transportFee < 0 || examFee < 0 || otherCharges < 0) {
      return { success: false, error: "Transport, exam, and other charges cannot be negative." };
    }

    const hasConcession = Boolean(payload.hasConcession);
    const concessionAmount =
      hasConcession && payload.concessionAmount !== undefined && payload.concessionAmount !== null
        ? roundCurrency(Number(payload.concessionAmount))
        : null;
    const concessionPercentage =
      hasConcession && payload.concessionPercentage !== undefined && payload.concessionPercentage !== null
        ? roundCurrency(Number(payload.concessionPercentage))
        : null;

    if (concessionAmount !== null && (!Number.isFinite(concessionAmount) || concessionAmount < 0)) {
      return { success: false, error: "Concession amount cannot be negative." };
    }
    if (
      concessionPercentage !== null &&
      (!Number.isFinite(concessionPercentage) || concessionPercentage < 0 || concessionPercentage > 100)
    ) {
      return { success: false, error: "Concession percentage must be between 0% and 100%." };
    }
    if (concessionAmount !== null && concessionAmount > baseMonthlyFee) {
      return {
        success: false,
        error: `Flat concession (${formatINR(concessionAmount)}) cannot exceed base monthly fee (${formatINR(baseMonthlyFee)}).`,
      };
    }

    // Verify student exists & is NOT frozen (TC_ISSUED / REJECTED / PASSED_OUT)
    const student = await prisma.student.findUnique({
      where: { srNumber: srUpper },
      include: {
        academicSessions: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!student) {
      return { success: false, error: `Student "${srUpper}" not found.` };
    }

    if (FROZEN_STUDENT_STATUSES.has(student.recordStatus)) {
      return {
        success: false,
        error: `Cannot create or modify fee profile for ${srUpper}: student status is "${student.recordStatus}".`,
      };
    }

    // Resolve class chronologically if blank/placeholder
    const sortedSessions = [...student.academicSessions].sort((a, b) => {
      const yA = parseSessionStartYear(a.sessionYear) ?? 0;
      const yB = parseSessionStartYear(b.sessionYear) ?? 0;
      if (yA !== yB) return yB - yA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const resolvedClass =
      payload.className?.trim() && payload.className.trim() !== "—"
        ? payload.className.trim()
        : student.currentClass || sortedSessions[0]?.className || student.admissionClass || "Class 1";

    const { netMonthlyFee } = computeNetMonthlyFee({
      baseMonthlyFee,
      hasConcession,
      concessionType: payload.concessionType,
      concessionPercentage,
      concessionAmount,
    });

    const profile = await prisma.studentFeeProfile.upsert({
      where: {
        studentSrNumber_sessionYear: {
          studentSrNumber: srUpper,
          sessionYear,
        },
      },
      create: {
        studentSrNumber: srUpper,
        sessionYear,
        className: resolvedClass,
        baseMonthlyFee,
        hasConcession,
        concessionType: hasConcession ? payload.concessionType || null : null,
        concessionPercentage: hasConcession ? concessionPercentage : null,
        concessionAmount: hasConcession ? concessionAmount : null,
        concessionReason: hasConcession ? payload.concessionReason?.trim() || null : null,
        netMonthlyFee,
        openingArrears,
        lateFeeRatePerMonth,
        feeRemarks: payload.feeRemarks?.trim() || null,
      },
      update: {
        className: resolvedClass,
        baseMonthlyFee,
        hasConcession,
        concessionType: hasConcession ? payload.concessionType || null : null,
        concessionPercentage: hasConcession ? concessionPercentage : null,
        concessionAmount: hasConcession ? concessionAmount : null,
        concessionReason: hasConcession ? payload.concessionReason?.trim() || null : null,
        netMonthlyFee,
        openingArrears,
        lateFeeRatePerMonth,
        feeRemarks: payload.feeRemarks?.trim() || null,
      },
    });

    await recordAuditLogAction({
      actionType: "FEE_PROFILE_SAVED",
      studentSrNumber: srUpper,
      prefix: "FPR",
      details: {
        feeProfileId: profile.id,
        sessionYear,
        className: resolvedClass,
        baseMonthlyFee,
        netMonthlyFee,
        openingArrears,
        hasConcession,
        concessionType: profile.concessionType,
      },
    });

    try {
      revalidatePath(`/students/${encodeURIComponent(srUpper)}`);
      revalidatePath("/fees");
    } catch {
      // Safe outside Next.js request context
    }

    return { success: true, profile };
  } catch (error) {
    console.error("Failed to upsert fee profile:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save fee profile.",
    };
  }
}

// ─────────────────────────────────────────────────────
// RECORD FEE PAYMENT (Transactional, Atomic Receipt #, Overpayment Guard)
// ─────────────────────────────────────────────────────

export interface RecordFeePaymentPayload {
  studentSrNumber: string;
  feeProfileId: string;
  sessionYear: string;
  className: string;
  monthCovered: string; // e.g. "April 2026"
  installmentNumber?: number;
  installmentPaid: number;
  lateFeeFine: number;
  modeOfPayment: string;
  transactionReference?: string;
  paymentReceivedBy: string;
  paymentDate?: string; // ISO date string; defaults to now
  dueDate?: string; // Optional override; derived deterministically from monthCovered + SchoolSettings
  remarks?: string;
}

export async function recordFeePayment(payload: RecordFeePaymentPayload) {
  try {
    const srUpper = payload.studentSrNumber?.trim().toUpperCase();
    if (!srUpper) {
      return { success: false, error: "Student SR Number is required." };
    }

    if (!payload.paymentReceivedBy?.trim()) {
      return { success: false, error: "Payment received by (cashier name) is required." };
    }

    const parsedMonth = parseMonthLabel(payload.monthCovered);
    if (!parsedMonth) {
      return {
        success: false,
        error: `Invalid month format "${payload.monthCovered}". Expected e.g. "April 2026".`,
      };
    }

    const installmentPaid = roundCurrency(Number(payload.installmentPaid));
    const lateFeeFine = roundCurrency(Number(payload.lateFeeFine ?? 0));

    if (!Number.isFinite(installmentPaid) || installmentPaid <= 0) {
      return { success: false, error: "Installment amount must be greater than ₹0." };
    }
    if (!Number.isFinite(lateFeeFine) || lateFeeFine < 0) {
      return { success: false, error: "Late fee fine cannot be negative." };
    }

    const modeOfPayment = (payload.modeOfPayment || "CASH").trim().toUpperCase();
    if (!VALID_PAYMENT_MODES.has(modeOfPayment)) {
      return { success: false, error: `Unsupported payment mode "${modeOfPayment}".` };
    }

    const now = new Date();
    const resolvedPaymentDate = payload.paymentDate ? new Date(payload.paymentDate) : now;
    if (isNaN(resolvedPaymentDate.getTime())) {
      return { success: false, error: "Invalid payment date supplied." };
    }

    const settings = await getSchoolSettingsAction();
    const computedDueDate =
      getDueDateForMonth(parsedMonth.normalizedLabel, settings) ??
      (payload.dueDate ? new Date(payload.dueDate) : now);
    if (isNaN(computedDueDate.getTime())) {
      return { success: false, error: "Unable to determine due date for selected month." };
    }

    const totalPaid = roundCurrency(installmentPaid + lateFeeFine);
    const receiptYear = resolvedPaymentDate.getFullYear();
    const receiptPrefix = `TH/FEE/${receiptYear}/`;

    // Atomic transaction: verify student status, verify remaining monthly balance,
    // generate collision-free max-suffix receipt number, snapshot concession, create payment.
    const txResult = await prisma.$transaction(async (tx) => {
      const feeProfile = await tx.studentFeeProfile.findUnique({
        where: { id: payload.feeProfileId },
        include: {
          student: {
            select: {
              srNumber: true,
              firstName: true,
              middleName: true,
              lastName: true,
              recordStatus: true,
            },
          },
          payments: true,
        },
      });

      if (!feeProfile || feeProfile.studentSrNumber !== srUpper) {
        throw new Error("Fee profile not found for this student.");
      }

      if (FROZEN_STUDENT_STATUSES.has(feeProfile.student.recordStatus)) {
        throw new Error(
          `Fee collection blocked: scholar ${srUpper} has frozen status "${feeProfile.student.recordStatus}".`
        );
      }

      // Sum existing VALID payments for this exact monthCovered (exclude VOIDED & BOUNCED)
      const validMonthPayments = feeProfile.payments.filter((p) => {
        if (!isPaymentCountedAsValid(p.status)) return false;
        const pm = parseMonthLabel(p.monthCovered);
        const key = pm ? pm.normalizedLabel : p.monthCovered.trim();
        return key === parsedMonth.normalizedLabel;
      });

      const paidSoFar = roundCurrency(
        validMonthPayments.reduce((s, p) => s + (p.installmentPaid || 0), 0)
      );
      const remainingForMonth = roundCurrency(Math.max(0, feeProfile.netMonthlyFee - paidSoFar));

      if (feeProfile.netMonthlyFee > 0 && remainingForMonth <= 0.005) {
        throw new Error(
          `${parsedMonth.normalizedLabel} is already fully paid (${formatINR(paidSoFar)} collected against ${formatINR(feeProfile.netMonthlyFee)} due).`
        );
      }

      if (feeProfile.netMonthlyFee > 0 && installmentPaid > remainingForMonth + 0.005) {
        throw new Error(
          `Overpayment blocked: ${formatINR(installmentPaid)} exceeds remaining balance of ${formatINR(remainingForMonth)} for ${parsedMonth.normalizedLabel} (already paid: ${formatINR(paidSoFar)}).`
        );
      }

      // Compute safe unique installment number for this month
      const usedInstallments = new Set(validMonthPayments.map((p) => p.installmentNumber));
      let installmentNumber = Math.max(1, Math.floor(Number(payload.installmentNumber) || 1));
      while (usedInstallments.has(installmentNumber)) {
        installmentNumber += 1;
      }

      // Generate strictly increasing receipt number from highest numeric suffix (never count()+1)
      const existingReceipts = await tx.feePayment.findMany({
        where: { receiptNumber: { startsWith: receiptPrefix } },
        select: { receiptNumber: true },
      });

      let maxSeq = 0;
      for (const r of existingReceipts) {
        const suffix = r.receiptNumber.slice(receiptPrefix.length);
        const num = parseInt(suffix, 10);
        if (!isNaN(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
      const receiptNumber = `${receiptPrefix}${String(maxSeq + 1).padStart(4, "0")}`;

      // Immutable concession snapshot at time of payment
      const { concessionSnapshot } = computeNetMonthlyFee({
        baseMonthlyFee: feeProfile.baseMonthlyFee,
        hasConcession: feeProfile.hasConcession,
        concessionType: feeProfile.concessionType,
        concessionPercentage: feeProfile.concessionPercentage,
        concessionAmount: feeProfile.concessionAmount,
      });

      const initialStatus = modeOfPayment === "CHEQUE" ? "PENDING_CLEARANCE" : "PAID";

      const payment = await tx.feePayment.create({
        data: {
          receiptNumber,
          studentSrNumber: srUpper,
          feeProfileId: feeProfile.id,
          sessionYear: feeProfile.sessionYear,
          className: payload.className?.trim() || feeProfile.className,
          monthCovered: parsedMonth.normalizedLabel,
          installmentNumber,
          installmentPaid,
          lateFeeFine,
          totalPaid,
          modeOfPayment,
          transactionReference: payload.transactionReference?.trim() || null,
          paymentReceivedBy: payload.paymentReceivedBy.trim(),
          paymentDate: resolvedPaymentDate,
          dueDate: computedDueDate,
          status: initialStatus,
          remarks: payload.remarks?.trim() || null,
          concessionSnapshot,
        },
      });

      return {
        payment,
        studentFullName: formatStudentFullName(
          feeProfile.student.firstName,
          feeProfile.student.middleName,
          feeProfile.student.lastName
        ),
        balanceAfterPayment: roundCurrency(Math.max(0, remainingForMonth - installmentPaid)),
      };
    });

    // Write verifiable AuditLog outside transaction with deterministic Trace ID
    const receiptTraceCode = getReceiptTraceCode(txResult.payment.receiptNumber);
    await recordAuditLogAction({
      actionType: "FEE_PAYMENT",
      studentSrNumber: srUpper,
      traceCode: receiptTraceCode,
      details: {
        receiptNumber: txResult.payment.receiptNumber,
        studentName: txResult.studentFullName,
        sessionYear: txResult.payment.sessionYear,
        className: txResult.payment.className,
        monthCovered: txResult.payment.monthCovered,
        installmentNumber: txResult.payment.installmentNumber,
        installmentPaid: txResult.payment.installmentPaid,
        lateFeeFine: txResult.payment.lateFeeFine,
        totalPaid: txResult.payment.totalPaid,
        balanceAfterPayment: txResult.balanceAfterPayment,
        concessionSnapshot: txResult.payment.concessionSnapshot,
        modeOfPayment: txResult.payment.modeOfPayment,
        status: txResult.payment.status,
        paymentReceivedBy: txResult.payment.paymentReceivedBy,
      },
    });

    try {
      revalidatePath(`/students/${encodeURIComponent(srUpper)}`);
      revalidatePath("/fees");
      revalidatePath(`/fees/receipt/${encodeURIComponent(txResult.payment.receiptNumber)}`);
    } catch {
      // Safe outside Next.js request context
    }

    return {
      success: true,
      payment: txResult.payment,
      traceCode: receiptTraceCode,
      balanceAfterPayment: txResult.balanceAfterPayment,
    };
  } catch (error) {
    console.error("Failed to record fee payment:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to record payment.",
    };
  }
}

// ─────────────────────────────────────────────────────
// VOID / BOUNCE / CHEQUE CLEARANCE ACTION (Director-Gated)
// ─────────────────────────────────────────────────────

export interface UpdateFeePaymentStatusPayload {
  paymentId: string;
  status: "PAID" | "PENDING_CLEARANCE" | "BOUNCED" | "VOIDED";
  reason?: string;
}

export async function updateFeePaymentStatusAction(payload: UpdateFeePaymentStatusPayload) {
  try {
    const isDirector = await verifyDirectorSession();
    if (!isDirector) {
      return {
        success: false,
        error: "Unauthorized. Director Master Key login is required to void, bounce, or alter payment status.",
      };
    }

    const nextStatus = payload.status?.trim().toUpperCase();
    if (!VALID_PAYMENT_STATUSES.has(nextStatus)) {
      return { success: false, error: `Invalid payment status "${payload.status}".` };
    }

    const cleanReason = payload.reason?.trim() || "";
    if ((nextStatus === "VOIDED" || nextStatus === "BOUNCED") && !cleanReason) {
      return {
        success: false,
        error: `A reason is required to mark a payment as ${nextStatus}.`,
      };
    }

    const existing = await prisma.feePayment.findUnique({
      where: { id: payload.paymentId },
    });

    if (!existing) {
      return { success: false, error: "Payment record not found." };
    }

    if (existing.status === nextStatus) {
      return { success: false, error: `Payment is already marked as ${nextStatus}.` };
    }

    const isReversal = nextStatus === "VOIDED" || nextStatus === "BOUNCED";

    const updated = await prisma.feePayment.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        voidedAt: isReversal ? new Date() : null,
        voidReason: isReversal ? cleanReason : null,
        voidedBy: isReversal ? "Director (Executive Key)" : null,
      },
    });

    await recordAuditLogAction({
      actionType:
        nextStatus === "VOIDED"
          ? "FEE_PAYMENT_VOIDED"
          : nextStatus === "BOUNCED"
          ? "FEE_PAYMENT_BOUNCED"
          : "FEE_PAYMENT_STATUS_UPDATED",
      studentSrNumber: existing.studentSrNumber,
      prefix: isReversal ? "FVOID" : "FCLR",
      details: {
        paymentId: existing.id,
        receiptNumber: existing.receiptNumber,
        previousStatus: existing.status,
        newStatus: nextStatus,
        reason: cleanReason || "Status updated by Director",
        updatedBy: "Director (Executive Key)",
        timestamp: new Date().toISOString(),
      },
    });

    try {
      revalidatePath("/fees");
      revalidatePath(`/fees/receipt/${encodeURIComponent(existing.receiptNumber)}`);
      revalidatePath(`/students/${encodeURIComponent(existing.studentSrNumber)}`);
    } catch {
      // Safe outside Next.js request context
    }

    return {
      success: true,
      payment: updated,
      message: `Receipt ${existing.receiptNumber} updated to ${nextStatus}.`,
    };
  } catch (error) {
    console.error("Failed to update fee payment status:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update payment status.",
    };
  }
}

// ─────────────────────────────────────────────────────
// UNIFIED FEES DASHBOARD DATA LOADER (Single Source of Truth)
// ─────────────────────────────────────────────────────

export interface FeesDashboardFilters {
  search?: string;
  sessionYear?: string;
  className?: string;
}

export interface EnrichedFeeProfileDTO {
  id: string;
  studentSrNumber: string;
  sessionYear: string;
  className: string;
  baseMonthlyFee: number;
  hasConcession: boolean;
  concessionType: string | null;
  concessionPercentage: number | null;
  concessionAmount: number | null;
  concessionReason: string | null;
  netMonthlyFee: number;
  openingArrears: number;
  lateFeeRatePerMonth: number;
  feeRemarks: string | null;
  student: {
    firstName: string;
    middleName: string | null;
    lastName: string;
    fullName: string;
    srNumber: string;
    photoPath: string | null;
    recordStatus: string;
  };
  payments: {
    id: string;
    receiptNumber: string;
    studentSrNumber: string;
    studentFullName: string;
    sessionYear: string;
    className: string;
    monthCovered: string;
    installmentNumber: number;
    installmentPaid: number;
    lateFeeFine: number;
    totalPaid: number;
    modeOfPayment: string;
    transactionReference: string | null;
    paymentReceivedBy: string;
    paymentDate: string;
    dueDate: string;
    status: string;
    remarks: string | null;
    voidedAt: string | null;
    voidReason: string | null;
    voidedBy: string | null;
    concessionSnapshot: string | null;
  }[];
  ledger: FeeProfileLedgerSummary;
}

export interface RecentFeePaymentDTO {
  id: string;
  receiptNumber: string;
  studentSrNumber: string;
  studentFullName: string;
  sessionYear: string;
  className: string;
  monthCovered: string;
  installmentNumber: number;
  installmentPaid: number;
  lateFeeFine: number;
  totalPaid: number;
  modeOfPayment: string;
  transactionReference: string | null;
  paymentReceivedBy: string;
  paymentDate: string;
  dueDate: string;
  status: string;
  remarks: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  voidedBy: string | null;
  concessionSnapshot: string | null;
}

export interface ActiveStudentFeeOptionDTO {
  srNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  resolvedClass: string;
  recordStatus: string;
}

export async function getFeesDashboardData(filters: FeesDashboardFilters = {}) {
  try {
    const { search, sessionYear, className } = filters;
    const settings = await getSchoolSettingsAction();
    const isDirector = await verifyDirectorSession();
    const now = new Date();
    const currentMonthLabel = getCurrentMonthLabel(now);

    const [profilesRaw, recentPaymentsRaw, activeStudentsRaw] = await Promise.all([
      prisma.studentFeeProfile.findMany({
        where: {
          AND: [
            sessionYear ? { sessionYear: normalizeSessionYear(sessionYear) } : {},
            className ? { className: { contains: className } } : {},
          ],
        },
        include: {
          student: {
            select: {
              firstName: true,
              middleName: true,
              lastName: true,
              srNumber: true,
              photoPath: true,
              recordStatus: true,
            },
          },
          payments: {
            orderBy: { paymentDate: "desc" },
          },
        },
        orderBy: [{ sessionYear: "desc" }, { createdAt: "desc" }],
      }),
      prisma.feePayment.findMany({
        take: 40,
        orderBy: { paymentDate: "desc" },
        include: {
          feeProfile: {
            select: {
              student: {
                select: {
                  firstName: true,
                  middleName: true,
                  lastName: true,
                },
              },
            },
          },
        },
      }),
      // Strictly active students for new profile assignment (exclude TC_ISSUED, REJECTED, PASSED_OUT)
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
          recordStatus: true,
          academicSessions: {
            select: { sessionYear: true, className: true, createdAt: true },
          },
        },
        orderBy: { firstName: "asc" },
      }),
    ]);

    const searchLower = search?.trim().toLowerCase() || "";

    const enriched: EnrichedFeeProfileDTO[] = profilesRaw
      .map((profile) => {
        const fullName = formatStudentFullName(
          profile.student.firstName,
          profile.student.middleName,
          profile.student.lastName
        );
        const ledger = computeFeeProfileLedger(profile, profile.payments, settings, now);

        return {
          id: profile.id,
          studentSrNumber: profile.studentSrNumber,
          sessionYear: profile.sessionYear,
          className: profile.className,
          baseMonthlyFee: profile.baseMonthlyFee,
          hasConcession: profile.hasConcession,
          concessionType: profile.concessionType,
          concessionPercentage: profile.concessionPercentage,
          concessionAmount: profile.concessionAmount,
          concessionReason: profile.concessionReason,
          netMonthlyFee: profile.netMonthlyFee,
          openingArrears: profile.openingArrears,
          lateFeeRatePerMonth: profile.lateFeeRatePerMonth,
          feeRemarks: profile.feeRemarks,
          student: {
            firstName: profile.student.firstName,
            middleName: profile.student.middleName,
            lastName: profile.student.lastName,
            fullName,
            srNumber: profile.student.srNumber,
            photoPath: profile.student.photoPath,
            recordStatus: profile.student.recordStatus,
          },
          payments: profile.payments.map((p) => ({
            id: p.id,
            receiptNumber: p.receiptNumber,
            studentSrNumber: p.studentSrNumber,
            studentFullName: fullName,
            sessionYear: p.sessionYear,
            className: p.className,
            monthCovered: p.monthCovered,
            installmentNumber: p.installmentNumber,
            installmentPaid: p.installmentPaid,
            lateFeeFine: p.lateFeeFine,
            totalPaid: p.totalPaid,
            modeOfPayment: p.modeOfPayment,
            transactionReference: p.transactionReference,
            paymentReceivedBy: p.paymentReceivedBy,
            paymentDate: p.paymentDate.toISOString(),
            dueDate: p.dueDate.toISOString(),
            status: p.status,
            remarks: p.remarks,
            voidedAt: p.voidedAt ? p.voidedAt.toISOString() : null,
            voidReason: p.voidReason,
            voidedBy: p.voidedBy,
            concessionSnapshot: p.concessionSnapshot,
          })),
          ledger,
        };
      })
      .filter((p) => {
        if (!searchLower) return true;
        return (
          p.student.fullName.toLowerCase().includes(searchLower) ||
          p.student.srNumber.toLowerCase().includes(searchLower) ||
          p.className.toLowerCase().includes(searchLower)
        );
      });

    const activeProfiles = enriched.filter(
      (p) => !FROZEN_STUDENT_STATUSES.has(p.student.recordStatus)
    );

    const stats = {
      totalStudentsWithFees: activeProfiles.length,
      totalOverdue: activeProfiles.filter((p) => p.ledger.isOverdueNow).length,
      totalPaidThisMonth: activeProfiles.filter((p) => p.ledger.currentMonthPaid).length,
      totalCollectionAllTime: roundCurrency(
        enriched.reduce((s, p) => s + p.ledger.totalCollected, 0)
      ),
      totalPendingYtd: roundCurrency(
        activeProfiles.reduce((s, p) => s + p.ledger.totalPendingBalance, 0)
      ),
    };

    const recentPayments: RecentFeePaymentDTO[] = recentPaymentsRaw.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      studentSrNumber: p.studentSrNumber,
      studentFullName: formatStudentFullName(
        p.feeProfile.student.firstName,
        p.feeProfile.student.middleName,
        p.feeProfile.student.lastName
      ),
      sessionYear: p.sessionYear,
      className: p.className,
      monthCovered: p.monthCovered,
      installmentNumber: p.installmentNumber,
      installmentPaid: p.installmentPaid,
      lateFeeFine: p.lateFeeFine,
      totalPaid: p.totalPaid,
      modeOfPayment: p.modeOfPayment,
      transactionReference: p.transactionReference,
      paymentReceivedBy: p.paymentReceivedBy,
      paymentDate: p.paymentDate.toISOString(),
      dueDate: p.dueDate.toISOString(),
      status: p.status,
      remarks: p.remarks,
      voidedAt: p.voidedAt ? p.voidedAt.toISOString() : null,
      voidReason: p.voidReason,
      voidedBy: p.voidedBy,
      concessionSnapshot: p.concessionSnapshot,
    }));

    const allStudents: ActiveStudentFeeOptionDTO[] = activeStudentsRaw.map((s) => {
      const sortedSessions = [...s.academicSessions].sort((a, b) => {
        const yA = parseSessionStartYear(a.sessionYear) ?? 0;
        const yB = parseSessionStartYear(b.sessionYear) ?? 0;
        if (yA !== yB) return yB - yA;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      const resolvedClass =
        s.currentClass || sortedSessions[0]?.className || s.admissionClass || "Class 1";
      return {
        srNumber: s.srNumber,
        firstName: s.firstName,
        middleName: s.middleName,
        lastName: s.lastName,
        fullName: formatStudentFullName(s.firstName, s.middleName, s.lastName),
        resolvedClass,
        recordStatus: s.recordStatus,
      };
    });

    return {
      success: true,
      profiles: enriched,
      stats,
      recentPayments,
      allStudents,
      settings,
      currentMonthLabel,
      isDirector,
    };
  } catch (error) {
    console.error("Failed to load fees dashboard:", error);
    return {
      success: false,
      profiles: [] as EnrichedFeeProfileDTO[],
      stats: {
        totalStudentsWithFees: 0,
        totalOverdue: 0,
        totalPaidThisMonth: 0,
        totalCollectionAllTime: 0,
        totalPendingYtd: 0,
      },
      recentPayments: [] as RecentFeePaymentDTO[],
      allStudents: [] as ActiveStudentFeeOptionDTO[],
      settings: DEFAULT_SCHOOL_FEE_SETTINGS,
      currentMonthLabel: getCurrentMonthLabel(),
      isDirector: false,
      error: error instanceof Error ? error.message : "Failed to load fees data.",
    };
  }
}
