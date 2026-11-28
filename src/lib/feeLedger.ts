import { parseSessionStartYear, normalizeSessionYear } from "./classHierarchy";

/**
 * Shared Deterministic Fee Ledger & Session Math Engine
 *
 * Pure TypeScript module (zero Prisma / Node-only imports) used by BOTH
 * server actions (`feeActions.ts`), server pages (`fees/page.tsx`, receipts),
 * and client components (`FeesDashboardClient.tsx`).
 */

// ─────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────

export interface SchoolFeeSettingsConfig {
  activeSessionYear: string;
  feeDueDayOfMonth: number;
  feeDueFollowingMonth: boolean;
  defaultLateFinePerDay: number;
}

export const DEFAULT_SCHOOL_FEE_SETTINGS: SchoolFeeSettingsConfig = {
  activeSessionYear: "2026-2027",
  feeDueDayOfMonth: 10,
  feeDueFollowingMonth: false,
  defaultLateFinePerDay: 0,
};

export interface FeePaymentInput {
  id: string;
  receiptNumber: string;
  monthCovered: string;
  installmentNumber: number;
  installmentPaid: number;
  lateFeeFine: number;
  totalPaid: number;
  status: string;
  paymentDate: Date | string;
}

export interface FeeProfileInput {
  sessionYear: string;
  baseMonthlyFee: number;
  netMonthlyFee: number;
  openingArrears?: number | null;
  lateFeeRatePerMonth: number;
  transportFee?: number | null;
  examFee?: number | null;
  otherCharges?: number | null;
}

export type MonthPaymentStatus = "PAID" | "PARTIAL" | "UNPAID";

export interface MonthLedgerRow {
  monthLabel: string;
  monthIndex: number; // 0..11
  year: number;
  expectedAmount: number;
  paidAmount: number; // Sum of valid installmentPaid
  lateFinePaid: number; // Sum of valid lateFeeFine
  totalPaid: number; // Sum of valid totalPaid
  remainingBalance: number;
  status: MonthPaymentStatus;
  isElapsed: boolean;
  isOverdue: boolean;
  daysOverdue: number;
  monthsOverdue: number;
  suggestedLateFine: number;
  dueDateIso: string | null;
  nextInstallmentNumber: number;
  validPaymentCount: number;
}

export interface FeeProfileLedgerSummary {
  sessionYear: string;
  monthlyCharge: number;
  openingArrears: number;
  elapsedMonthsCount: number;
  ytdExpectedFee: number;
  annualExpectedFee: number;
  totalTuitionCollected: number;
  totalLateFineCollected: number;
  totalCollected: number;
  totalPendingBalance: number; // YTD unpaid principal + openingArrears
  annualPendingBalance: number; // Full 12-month unpaid principal + openingArrears
  currentMonthLabel: string;
  currentMonthStatus: MonthPaymentStatus;
  currentMonthPaid: boolean; // True ONLY when fully paid (fixes ₹1 loophole)
  currentMonthRemaining: number;
  isOverdueNow: boolean; // True if ANY elapsed month is overdue
  overdueMonths: MonthLedgerRow[];
  totalSuggestedLateFine: number;
  suggestedLateFineForCurrentMonth: number;
  paidMonthsList: string[]; // Fully paid months only
  partialMonthsList: string[]; // Partially paid months
  months: MonthLedgerRow[];
}

// ─────────────────────────────────────────────────────
// CURRENCY & TRACE UTILITIES
// ─────────────────────────────────────────────────────

/** Normalizes floating-point currency math to exact 2-decimal precision. */
export function roundCurrency(val: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/** Formats currency cleanly for Indian Rupee display. */
export function formatINR(amount: number): string {
  const clean = roundCurrency(amount);
  const hasDecimals = Math.abs(clean % 1) > 0.001;
  return `₹${clean.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Deterministically converts a receipt number into a URL-safe AuditLog trace code.
 * Examples:
 *   "TH/FEE/2026/0001" -> "FEE-2026-0001"
 *   "REC-2026-0001"    -> "FEE-REC-2026-0001"
 */
export function getReceiptTraceCode(receiptNumber: string): string {
  const clean = (receiptNumber || "").trim().toUpperCase();
  const thMatch = clean.match(/^TH\/FEE\/(\d{4})\/(\d+)$/);
  if (thMatch) {
    return `FEE-${thMatch[1]}-${thMatch[2]}`;
  }
  const normalized = clean.replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return normalized.startsWith("FEE-") ? normalized : `FEE-${normalized}`;
}

/** Returns true only for statuses that count toward collected tuition/dues. */
export function isPaymentCountedAsValid(status?: string | null): boolean {
  const upper = (status || "PAID").trim().toUpperCase();
  return upper !== "BOUNCED" && upper !== "VOIDED";
}

// ─────────────────────────────────────────────────────
// DETERMINISTIC MONTH PARSING & ACADEMIC SESSION MONTHS
// ─────────────────────────────────────────────────────

const CALENDAR_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const ACADEMIC_MONTH_ORDER = [
  { name: "April", monthIndex: 3, yearOffset: 0 },
  { name: "May", monthIndex: 4, yearOffset: 0 },
  { name: "June", monthIndex: 5, yearOffset: 0 },
  { name: "July", monthIndex: 6, yearOffset: 0 },
  { name: "August", monthIndex: 7, yearOffset: 0 },
  { name: "September", monthIndex: 8, yearOffset: 0 },
  { name: "October", monthIndex: 9, yearOffset: 0 },
  { name: "November", monthIndex: 10, yearOffset: 0 },
  { name: "December", monthIndex: 11, yearOffset: 0 },
  { name: "January", monthIndex: 0, yearOffset: 1 },
  { name: "February", monthIndex: 1, yearOffset: 1 },
  { name: "March", monthIndex: 2, yearOffset: 1 },
] as const;

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

/** Deterministic "April 2026" formatting (never depends on OS/Node locale). */
export function formatMonthLabel(year: number, monthIndex: number): string {
  const safeIdx = ((monthIndex % 12) + 12) % 12;
  return `${CALENDAR_MONTH_NAMES[safeIdx]} ${year}`;
}

/** Deterministic current calendar month label, e.g., "November 2026". */
export function getCurrentMonthLabel(referenceDate: Date = new Date()): string {
  return formatMonthLabel(referenceDate.getFullYear(), referenceDate.getMonth());
}

/**
 * Explicitly parses "April 2026" (or "Apr 2026") without locale-fragile `new Date("1 April 2026")`.
 */
export function parseMonthLabel(
  monthLabel?: string | null
): { monthIndex: number; monthName: string; year: number; normalizedLabel: string } | null {
  if (!monthLabel || typeof monthLabel !== "string") return null;
  const match = monthLabel.trim().match(/^([a-zA-Z]+)\s+(\d{4})$/);
  if (!match) return null;

  const monthKey = match[1].toLowerCase();
  const year = parseInt(match[2], 10);
  const monthIndex = MONTH_NAME_TO_INDEX[monthKey];

  if (monthIndex === undefined || isNaN(year) || year < 1990 || year > 2100) {
    return null;
  }

  const monthName = CALENDAR_MONTH_NAMES[monthIndex];
  return {
    monthIndex,
    monthName,
    year,
    normalizedLabel: `${monthName} ${year}`,
  };
}

/**
 * Generates the exact 12 academic months for a given sessionYear ("2026-2027" -> "April 2026" .. "March 2027").
 * Fixes the Jan–Mar year rollover bug completely.
 */
export function getAcademicSessionMonths(
  sessionYear: string
): { label: string; monthIndex: number; year: number }[] {
  const normalized = normalizeSessionYear(sessionYear);
  const startYear = parseSessionStartYear(normalized) ?? new Date().getFullYear();

  return ACADEMIC_MONTH_ORDER.map((m) => {
    const yr = startYear + m.yearOffset;
    return {
      label: `${m.name} ${yr}`,
      monthIndex: m.monthIndex,
      year: yr,
    };
  });
}

// ─────────────────────────────────────────────────────
// CONCESSION & NET FEE MATH
// ─────────────────────────────────────────────────────

const CONCESSION_LABELS: Record<string, string> = {
  SIBLING: "Sibling Concession",
  SINGLE_PARENT: "Single Parent Concession",
  NEED_BASED: "Need Based Concession",
  STAFF_WARD: "Staff Ward",
  MERIT: "Merit Scholarship",
};

export function computeNetMonthlyFee(params: {
  baseMonthlyFee: number;
  hasConcession: boolean;
  concessionType?: string | null;
  concessionPercentage?: number | null;
  concessionAmount?: number | null;
  transportFee?: number | null;
  examFee?: number | null;
  otherCharges?: number | null;
}): {
  netMonthlyFee: number;
  totalMonthlyCharge: number;
  discountAmount: number;
  concessionSnapshot: string | null;
} {
  const base = roundCurrency(Math.max(0, params.baseMonthlyFee || 0));
  let discount = 0;
  let concessionSnapshot: string | null = null;

  if (params.hasConcession) {
    const typeLabel = params.concessionType
      ? CONCESSION_LABELS[params.concessionType] || params.concessionType.replace(/_/g, " ")
      : "Fee Concession";

    if (params.concessionAmount && params.concessionAmount > 0) {
      discount = roundCurrency(Math.min(base, params.concessionAmount));
      concessionSnapshot = `${typeLabel} (Flat ${formatINR(discount)})`;
    } else if (params.concessionPercentage && params.concessionPercentage > 0) {
      const pct = Math.min(100, Math.max(0, params.concessionPercentage));
      discount = roundCurrency((base * pct) / 100);
      concessionSnapshot = `${typeLabel} (${pct}% / ${formatINR(discount)})`;
    }
  }

  const netMonthlyFee = roundCurrency(Math.max(0, base - discount));
  const extraCharges = roundCurrency(
    Math.max(0, params.transportFee || 0) +
      Math.max(0, params.examFee || 0) +
      Math.max(0, params.otherCharges || 0)
  );
  const totalMonthlyCharge = roundCurrency(netMonthlyFee + extraCharges);

  return {
    netMonthlyFee,
    totalMonthlyCharge,
    discountAmount: discount,
    concessionSnapshot,
  };
}

// ─────────────────────────────────────────────────────
// DUE DATE & LATE FINE ENGINE
// ─────────────────────────────────────────────────────

/**
 * Returns the exact end-of-day due Date for a given monthLabel based on SchoolSettings.
 */
export function getDueDateForMonth(
  monthLabel: string,
  settings: Pick<SchoolFeeSettingsConfig, "feeDueDayOfMonth" | "feeDueFollowingMonth"> = DEFAULT_SCHOOL_FEE_SETTINGS
): Date | null {
  const parsed = parseMonthLabel(monthLabel);
  if (!parsed) return null;

  const targetMonthOffset = settings.feeDueFollowingMonth ? 1 : 0;
  const targetYear = parsed.year + Math.floor((parsed.monthIndex + targetMonthOffset) / 12);
  const targetMonth = (parsed.monthIndex + targetMonthOffset) % 12;

  // Clamp due day to valid days in the target month (e.g. Feb 28/29)
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Math.floor(settings.feeDueDayOfMonth || 10)), daysInMonth);

  return new Date(targetYear, targetMonth, safeDay, 23, 59, 59, 999);
}

/**
 * Pure late-fine calculator used by both Server Actions and Client Components.
 */
export function computeLateFineForMonthPure(params: {
  monthLabel: string;
  lateFeeRatePerMonth: number;
  isFullyPaid: boolean;
  settings?: SchoolFeeSettingsConfig;
  referenceDate?: Date;
}): {
  isOverdue: boolean;
  daysOverdue: number;
  monthsOverdue: number;
  fineAmount: number;
  dueDate: Date | null;
} {
  const settings = params.settings ?? DEFAULT_SCHOOL_FEE_SETTINGS;
  const dueDate = getDueDateForMonth(params.monthLabel, settings);

  if (params.isFullyPaid || !dueDate) {
    return { isOverdue: false, daysOverdue: 0, monthsOverdue: 0, fineAmount: 0, dueDate };
  }

  const today = params.referenceDate ?? new Date();
  if (today.getTime() <= dueDate.getTime()) {
    return { isOverdue: false, daysOverdue: 0, monthsOverdue: 0, fineAmount: 0, dueDate };
  }

  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dueStart = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
  const daysOverdue = Math.max(1, Math.round((todayStart - dueStart) / (24 * 60 * 60 * 1000)));

  const rawMonthDiff =
    (today.getFullYear() - dueDate.getFullYear()) * 12 +
    (today.getMonth() - dueDate.getMonth());
  const monthsOverdue = Math.max(1, rawMonthDiff + (today.getDate() > dueDate.getDate() ? 1 : 0));

  const fineAmount =
    settings.defaultLateFinePerDay > 0
      ? roundCurrency(daysOverdue * settings.defaultLateFinePerDay)
      : roundCurrency(monthsOverdue * Math.max(0, params.lateFeeRatePerMonth || 0));

  return {
    isOverdue: true,
    daysOverdue,
    monthsOverdue,
    fineAmount,
    dueDate,
  };
}

// ─────────────────────────────────────────────────────
// FULL PROFILE LEDGER COMPUTATION
// ─────────────────────────────────────────────────────

/**
 * Computes the complete, authoritative monthly + YTD + annual fee ledger for a StudentFeeProfile.
 * - Excludes VOIDED and BOUNCED payments.
 * - Fixes the ₹1 partial-payment loophole (PAID only when paidForMonth >= expectedAmount).
 * - Evaluates overdue status across ALL elapsed months in the session, not just the current month.
 */
export function computeFeeProfileLedger(
  profile: FeeProfileInput,
  payments: FeePaymentInput[],
  settings: SchoolFeeSettingsConfig = DEFAULT_SCHOOL_FEE_SETTINGS,
  referenceDate: Date = new Date()
): FeeProfileLedgerSummary {
  const normalizedSession = normalizeSessionYear(profile.sessionYear);
  const sessionMonths = getAcademicSessionMonths(normalizedSession);

  const extraMonthly = roundCurrency(
    Math.max(0, profile.transportFee || 0) +
      Math.max(0, profile.examFee || 0) +
      Math.max(0, profile.otherCharges || 0)
  );
  const monthlyCharge = roundCurrency(Math.max(0, profile.netMonthlyFee) + extraMonthly);
  const openingArrears = roundCurrency(Math.max(0, profile.openingArrears || 0));

  // Filter valid payments (exclude VOIDED and BOUNCED)
  const validPayments = payments.filter((p) => isPaymentCountedAsValid(p.status));

  // Group valid payments by normalized month label
  const byMonth = new Map<string, FeePaymentInput[]>();
  for (const p of validPayments) {
    const parsed = parseMonthLabel(p.monthCovered);
    const key = parsed ? parsed.normalizedLabel : p.monthCovered.trim();
    const list = byMonth.get(key) ?? [];
    list.push(p);
    byMonth.set(key, list);
  }

  const refYearMonth = referenceDate.getFullYear() * 12 + referenceDate.getMonth();
  const currentMonthLabel = getCurrentMonthLabel(referenceDate);

  const monthRows: MonthLedgerRow[] = sessionMonths.map((sm) => {
    const monthPayments = byMonth.get(sm.label) ?? [];
    const paidAmount = roundCurrency(
      monthPayments.reduce((s, p) => s + (p.installmentPaid || 0), 0)
    );
    const lateFinePaid = roundCurrency(
      monthPayments.reduce((s, p) => s + (p.lateFeeFine || 0), 0)
    );
    const totalPaid = roundCurrency(
      monthPayments.reduce((s, p) => s + (p.totalPaid || 0), 0)
    );
    const remainingBalance = roundCurrency(Math.max(0, monthlyCharge - paidAmount));

    let status: MonthPaymentStatus = "UNPAID";
    if (monthlyCharge <= 0 || remainingBalance <= 0.005) {
      status = "PAID";
    } else if (paidAmount > 0) {
      status = "PARTIAL";
    }

    const rowYearMonth = sm.year * 12 + sm.monthIndex;
    const isElapsed = rowYearMonth <= refYearMonth;

    const lateInfo = computeLateFineForMonthPure({
      monthLabel: sm.label,
      lateFeeRatePerMonth: profile.lateFeeRatePerMonth,
      isFullyPaid: status === "PAID",
      settings,
      referenceDate,
    });

    const maxInst = monthPayments.reduce(
      (max, p) => (p.installmentNumber > max ? p.installmentNumber : max),
      0
    );

    return {
      monthLabel: sm.label,
      monthIndex: sm.monthIndex,
      year: sm.year,
      expectedAmount: monthlyCharge,
      paidAmount,
      lateFinePaid,
      totalPaid,
      remainingBalance,
      status,
      isElapsed,
      isOverdue: lateInfo.isOverdue,
      daysOverdue: lateInfo.daysOverdue,
      monthsOverdue: lateInfo.monthsOverdue,
      suggestedLateFine: lateInfo.fineAmount,
      dueDateIso: lateInfo.dueDate ? lateInfo.dueDate.toISOString() : null,
      nextInstallmentNumber: maxInst + 1,
      validPaymentCount: monthPayments.length,
    };
  });

  const elapsedMonthsCount = monthRows.filter((m) => m.isElapsed).length;
  const ytdExpectedFee = roundCurrency(elapsedMonthsCount * monthlyCharge + openingArrears);
  const annualExpectedFee = roundCurrency(12 * monthlyCharge + openingArrears);

  const totalTuitionCollected = roundCurrency(
    validPayments.reduce((s, p) => s + (p.installmentPaid || 0), 0)
  );
  const totalLateFineCollected = roundCurrency(
    validPayments.reduce((s, p) => s + (p.lateFeeFine || 0), 0)
  );
  const totalCollected = roundCurrency(
    validPayments.reduce((s, p) => s + (p.totalPaid || 0), 0)
  );

  // Principal dues owed (late fines do not offset tuition principal)
  const totalPendingBalance = roundCurrency(Math.max(0, ytdExpectedFee - totalTuitionCollected));
  const annualPendingBalance = roundCurrency(Math.max(0, annualExpectedFee - totalTuitionCollected));

  const overdueMonths = monthRows.filter((m) => m.isOverdue);
  const totalSuggestedLateFine = roundCurrency(
    overdueMonths.reduce((s, m) => s + m.suggestedLateFine, 0)
  );

  const currentMonthRow =
    monthRows.find((m) => m.monthLabel === currentMonthLabel) ??
    monthRows.filter((m) => m.isElapsed).slice(-1)[0] ??
    monthRows[0];

  const currentMonthStatus: MonthPaymentStatus = currentMonthRow?.status ?? "UNPAID";
  const currentMonthPaid = currentMonthStatus === "PAID";
  const currentMonthRemaining = currentMonthRow?.remainingBalance ?? monthlyCharge;

  return {
    sessionYear: normalizedSession,
    monthlyCharge,
    openingArrears,
    elapsedMonthsCount,
    ytdExpectedFee,
    annualExpectedFee,
    totalTuitionCollected,
    totalLateFineCollected,
    totalCollected,
    totalPendingBalance,
    annualPendingBalance,
    currentMonthLabel,
    currentMonthStatus,
    currentMonthPaid,
    currentMonthRemaining,
    isOverdueNow: overdueMonths.length > 0,
    overdueMonths,
    totalSuggestedLateFine,
    suggestedLateFineForCurrentMonth: currentMonthRow?.suggestedLateFine ?? 0,
    paidMonthsList: monthRows.filter((m) => m.status === "PAID").map((m) => m.monthLabel),
    partialMonthsList: monthRows.filter((m) => m.status === "PARTIAL").map((m) => m.monthLabel),
    months: monthRows,
  };
}
