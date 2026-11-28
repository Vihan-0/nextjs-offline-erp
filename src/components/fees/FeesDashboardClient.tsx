"use client";

import React, { useState, useTransition, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Plus,
  IndianRupee,
  User,
  AlertTriangle,
  CheckCircle2,
  X,
  Save,
  Loader2,
  AlertCircle,
  ChevronRight,
  Receipt,
  Clock,
  CreditCard,
  Banknote,
  Smartphone,
  Building2,
  Percent,
  Tag,
  MessageSquare,
  CalendarClock,
  Eye,
  Edit3,
  Settings,
  Ban,
  Check,
  Lock,
} from "lucide-react";
import {
  upsertStudentFeeProfile,
  recordFeePayment,
  updateFeePaymentStatusAction,
  updateSchoolSettingsAction,
  type UpsertFeeProfilePayload,
  type RecordFeePaymentPayload,
  type EnrichedFeeProfileDTO,
  type RecentFeePaymentDTO,
  type ActiveStudentFeeOptionDTO,
} from "@/actions/feeActions";
import {
  formatINR,
  roundCurrency,
  computeNetMonthlyFee,
  computeLateFineForMonthPure,
  getAcademicSessionMonths,
  type SchoolFeeSettingsConfig,
} from "@/lib/feeLedger";

// ─── Types ────────────────────────────────────────────

interface FeesDashboardClientProps {
  profiles: EnrichedFeeProfileDTO[];
  recentPayments: RecentFeePaymentDTO[];
  allStudents: ActiveStudentFeeOptionDTO[];
  settings: SchoolFeeSettingsConfig;
  currentMonthLabel: string;
  isDirector: boolean;
}

// ─── Constants ────────────────────────────────────────

const CONCESSION_TYPES = [
  { value: "SIBLING", label: "Sibling Concession" },
  { value: "SINGLE_PARENT", label: "Single Parent Concession" },
  { value: "NEED_BASED", label: "Need Based Concession" },
  { value: "STAFF_WARD", label: "Staff Ward" },
  { value: "MERIT", label: "Merit Scholarship" },
];

const PAYMENT_MODES = [
  { value: "CASH", label: "Cash", icon: Banknote },
  { value: "UPI", label: "UPI", icon: Smartphone },
  { value: "CHEQUE", label: "Cheque", icon: CreditCard },
  { value: "BANK_TRANSFER", label: "Bank Transfer", icon: Building2 },
];

const FROZEN_STATUSES = new Set(["TC_ISSUED", "REJECTED", "PASSED_OUT"]);

function formatDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function PaymentStatusBadge({ status }: { status: string }) {
  const upper = (status || "PAID").toUpperCase();
  if (upper === "PAID") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border bg-emerald-950/60 text-emerald-400 border-emerald-800/60">
        <CheckCircle2 className="w-2.5 h-2.5" />
        PAID
      </span>
    );
  }
  if (upper === "PENDING_CLEARANCE") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-950/60 text-amber-300 border-amber-800/60">
        <Clock className="w-2.5 h-2.5" />
        PENDING
      </span>
    );
  }
  if (upper === "BOUNCED") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border bg-rose-950/70 text-rose-300 border-rose-800/70">
        <AlertTriangle className="w-2.5 h-2.5" />
        BOUNCED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border bg-red-950/70 text-red-300 border-red-800/70">
      <Ban className="w-2.5 h-2.5" />
      VOIDED
    </span>
  );
}

// ─── Main Component ───────────────────────────────────

export function FeesDashboardClient({
  profiles: initialProfiles,
  recentPayments: initialRecentPayments,
  allStudents,
  settings: initialSettings,
  currentMonthLabel,
  isDirector,
}: FeesDashboardClientProps) {
  const router = useRouter();

  const [profiles, setProfiles] = useState<EnrichedFeeProfileDTO[]>(initialProfiles);
  const [recentPayments, setRecentPayments] = useState<RecentFeePaymentDTO[]>(initialRecentPayments);
  const [settings, setSettings] = useState<SchoolFeeSettingsConfig>(initialSettings);

  // Sync client state whenever server props refresh via router.refresh()
  useEffect(() => {
    setProfiles(initialProfiles);
  }, [initialProfiles]);

  useEffect(() => {
    setRecentPayments(initialRecentPayments);
  }, [initialRecentPayments]);

  useEffect(() => {
    setSettings(initialSettings);
  }, [initialSettings]);

  const [search, setSearch] = useState("");
  const [filterView, setFilterView] = useState<"ALL" | "OVERDUE" | "PARTIAL" | "PAID">("ALL");
  const [activeTab, setActiveTab] = useState<"profiles" | "recent">("profiles");

  // Top-level success toast (with optional receipt print link)
  const [globalNotice, setGlobalNotice] = useState<{
    ok: boolean;
    msg: string;
    receiptNumber?: string;
  } | null>(null);

  // ── Modals ──
  const [profileModalMode, setProfileModalMode] = useState<"create" | "edit" | null>(null);
  const [editingProfile, setEditingProfile] = useState<EnrichedFeeProfileDTO | null>(null);
  const [collectModal, setCollectModal] = useState<EnrichedFeeProfileDTO | null>(null);
  const [historyModal, setHistoryModal] = useState<EnrichedFeeProfileDTO | null>(null);
  const [settingsModal, setSettingsModal] = useState(false);

  // Director status change modal (Void / Bounce / Clear Cheque)
  const [statusModal, setStatusModal] = useState<{
    paymentId: string;
    receiptNumber: string;
    currentStatus: string;
    targetStatus: "PAID" | "BOUNCED" | "VOIDED";
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isStatusPending, startStatusTransition] = useTransition();

  // Keep historyModal in sync after router.refresh()
  useEffect(() => {
    if (historyModal) {
      const fresh = initialProfiles.find((p) => p.id === historyModal.id);
      if (fresh) setHistoryModal(fresh);
    }
  }, [initialProfiles, historyModal]);

  // ── Create / Edit Profile Form ──
  const [pfSR, setPfSR] = useState("");
  const [pfSessionYear, setPfSessionYear] = useState(settings.activeSessionYear);
  const [pfClassName, setPfClassName] = useState("");
  const [pfBaseFee, setPfBaseFee] = useState("2000");
  const [pfOpeningArrears, setPfOpeningArrears] = useState("0");
  const [pfLateFeeRate, setPfLateFeeRate] = useState("100");
  const [pfHasConcession, setPfHasConcession] = useState(false);
  const [pfConcessionType, setPfConcessionType] = useState("SIBLING");
  const [pfConcessionPct, setPfConcessionPct] = useState("");
  const [pfConcessionAmt, setPfConcessionAmt] = useState("");
  const [pfConcessionReason, setPfConcessionReason] = useState("");
  const [pfRemarks, setPfRemarks] = useState("");
  const [pfStatus, setPfStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isPfPending, startPfTransition] = useTransition();

  // ── Collect Payment Form ──
  const [cpMonth, setCpMonth] = useState(currentMonthLabel);
  const [cpInstallment, setCpInstallment] = useState("1");
  const [cpAmount, setCpAmount] = useState("");
  const [cpLateFine, setCpLateFine] = useState("0");
  const [cpMode, setCpMode] = useState("CASH");
  const [cpTxnRef, setCpTxnRef] = useState("");
  const [cpReceivedBy, setCpReceivedBy] = useState("");
  const [cpRemarks, setCpRemarks] = useState("");
  const [cpStatus, setCpStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isCpSubmitting, setIsCpSubmitting] = useState(false);
  const [isCpPending, startCpTransition] = useTransition();

  // ── School Settings Form (Director Only) ──
  const [stSessionYear, setStSessionYear] = useState(settings.activeSessionYear);
  const [stDueDay, setStDueDay] = useState(String(settings.feeDueDayOfMonth));
  const [stDueFollowing, setStDueFollowing] = useState(settings.feeDueFollowingMonth);
  const [stFinePerDay, setStFinePerDay] = useState(String(settings.defaultLateFinePerDay));
  const [stStatus, setStStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isStPending, startStTransition] = useTransition();

  // ── Filtering ──
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      const matchSearch =
        !q ||
        p.student.fullName.toLowerCase().includes(q) ||
        p.student.srNumber.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q) ||
        p.sessionYear.toLowerCase().includes(q);
      const matchFilter =
        filterView === "ALL" ||
        (filterView === "OVERDUE" && p.ledger.isOverdueNow) ||
        (filterView === "PARTIAL" && p.ledger.partialMonthsList.length > 0) ||
        (filterView === "PAID" && p.ledger.currentMonthPaid);
      return matchSearch && matchFilter;
    });
  }, [profiles, search, filterView]);

  // Active students without a fee profile for the selected sessionYear
  const studentsWithoutProfileForSession = useMemo(() => {
    const srWithProfile = new Set(
      profiles
        .filter((p) => p.sessionYear === pfSessionYear)
        .map((p) => p.studentSrNumber)
    );
    return allStudents.filter((s) => !srWithProfile.has(s.srNumber));
  }, [profiles, allStudents, pfSessionYear]);

  // Live preview of Net Monthly Fee in Create/Edit Profile Modal
  const liveProfilePreview = useMemo(() => {
    const base = parseFloat(pfBaseFee) || 0;
    const pct = pfConcessionPct ? parseFloat(pfConcessionPct) : null;
    const amt = pfConcessionAmt ? parseFloat(pfConcessionAmt) : null;
    return computeNetMonthlyFee({
      baseMonthlyFee: Math.max(0, base),
      hasConcession: pfHasConcession,
      concessionType: pfConcessionType,
      concessionPercentage: pct !== null && !isNaN(pct) ? Math.max(0, Math.min(100, pct)) : null,
      concessionAmount: amt !== null && !isNaN(amt) ? Math.max(0, amt) : null,
    });
  }, [pfBaseFee, pfHasConcession, pfConcessionType, pfConcessionPct, pfConcessionAmt]);

  // ── Open Create Profile Modal ──
  const openCreateProfileModal = () => {
    setEditingProfile(null);
    setProfileModalMode("create");
    setPfSR("");
    setPfSessionYear(settings.activeSessionYear);
    setPfClassName("");
    setPfBaseFee("2000");
    setPfOpeningArrears("0");
    setPfLateFeeRate("100");
    setPfHasConcession(false);
    setPfConcessionType("SIBLING");
    setPfConcessionPct("");
    setPfConcessionAmt("");
    setPfConcessionReason("");
    setPfRemarks("");
    setPfStatus(null);
  };

  // ── Open Edit Profile Modal ──
  const openEditProfileModal = (profile: EnrichedFeeProfileDTO) => {
    setEditingProfile(profile);
    setProfileModalMode("edit");
    setPfSR(profile.studentSrNumber);
    setPfSessionYear(profile.sessionYear);
    setPfClassName(profile.className);
    setPfBaseFee(String(profile.baseMonthlyFee));
    setPfOpeningArrears(String(profile.openingArrears ?? 0));
    setPfLateFeeRate(String(profile.lateFeeRatePerMonth ?? 100));
    setPfHasConcession(profile.hasConcession);
    setPfConcessionType(profile.concessionType || "SIBLING");
    setPfConcessionPct(
      profile.concessionPercentage !== null && profile.concessionPercentage !== undefined
        ? String(profile.concessionPercentage)
        : ""
    );
    setPfConcessionAmt(
      profile.concessionAmount !== null && profile.concessionAmount !== undefined
        ? String(profile.concessionAmount)
        : ""
    );
    setPfConcessionReason(profile.concessionReason || "");
    setPfRemarks(profile.feeRemarks || "");
    setPfStatus(null);
  };

  // ── Save Create/Edit Profile ──
  const handleSaveProfile = () => {
    const baseFee = parseFloat(pfBaseFee);
    const openingArrears = parseFloat(pfOpeningArrears || "0");
    const lateRate = parseFloat(pfLateFeeRate || "0");
    const pct = pfHasConcession && pfConcessionPct ? parseFloat(pfConcessionPct) : undefined;
    const amt = pfHasConcession && pfConcessionAmt ? parseFloat(pfConcessionAmt) : undefined;

    if (!pfSR) {
      setPfStatus({ ok: false, msg: "Please select a student." });
      return;
    }
    if (isNaN(baseFee) || baseFee < 0) {
      setPfStatus({ ok: false, msg: "Enter a valid non-negative monthly fee." });
      return;
    }
    if (isNaN(openingArrears) || openingArrears < 0) {
      setPfStatus({ ok: false, msg: "Opening arrears cannot be negative." });
      return;
    }
    if (isNaN(lateRate) || lateRate < 0) {
      setPfStatus({ ok: false, msg: "Late fee rate cannot be negative." });
      return;
    }
    if (pct !== undefined && (isNaN(pct) || pct < 0 || pct > 100)) {
      setPfStatus({ ok: false, msg: "Concession percentage must be between 0 and 100." });
      return;
    }
    if (amt !== undefined && (isNaN(amt) || amt < 0 || amt > baseFee)) {
      setPfStatus({ ok: false, msg: "Flat concession must be between ₹0 and Base Fee." });
      return;
    }

    const studentOpt = allStudents.find((s) => s.srNumber === pfSR);
    const resolvedClass =
      pfClassName.trim() ||
      editingProfile?.className ||
      studentOpt?.resolvedClass ||
      "Class 1";

    setPfStatus(null);
    startPfTransition(async () => {
      const payload: UpsertFeeProfilePayload = {
        studentSrNumber: pfSR,
        sessionYear: pfSessionYear,
        className: resolvedClass,
        baseMonthlyFee: roundCurrency(baseFee),
        openingArrears: roundCurrency(openingArrears),
        lateFeeRatePerMonth: roundCurrency(lateRate),
        hasConcession: pfHasConcession,
        concessionType: pfHasConcession ? pfConcessionType : undefined,
        concessionPercentage: pct,
        concessionAmount: amt,
        concessionReason: pfHasConcession ? pfConcessionReason : undefined,
        feeRemarks: pfRemarks || undefined,
      };

      const res = await upsertStudentFeeProfile(payload);
      if (res.success) {
        const displayName =
          editingProfile?.student.fullName || studentOpt?.fullName || pfSR;
        setProfileModalMode(null);
        setEditingProfile(null);
        setGlobalNotice({
          ok: true,
          msg:
            profileModalMode === "edit"
              ? `Updated fee profile for ${displayName} (${pfSessionYear}).`
              : `Created fee profile for ${displayName} (${pfSessionYear}).`,
        });
        router.refresh();
      } else {
        setPfStatus({ ok: false, msg: res.error || "Failed to save fee profile." });
      }
    });
  };

  // ── Session-accurate month options for active Collect Modal ──
  const collectMonthOptions = useMemo(() => {
    if (!collectModal) return [];
    return getAcademicSessionMonths(collectModal.sessionYear).map((m) => m.label);
  }, [collectModal]);

  // Selected month ledger row inside Collect Modal
  const selectedCollectMonthRow = useMemo(() => {
    if (!collectModal) return null;
    return (
      collectModal.ledger.months.find((m) => m.monthLabel === cpMonth) ?? null
    );
  }, [collectModal, cpMonth]);

  // Re-sync suggested amount, installment #, and dynamic late fine whenever month changes
  const applyMonthDefaults = (profile: EnrichedFeeProfileDTO, targetMonth: string) => {
    const row = profile.ledger.months.find((m) => m.monthLabel === targetMonth);
    if (row) {
      setCpAmount(row.remainingBalance > 0 ? String(row.remainingBalance) : "0");
      setCpInstallment(String(row.nextInstallmentNumber));
      setCpLateFine(String(row.suggestedLateFine));
    } else {
      const fineCalc = computeLateFineForMonthPure({
        monthLabel: targetMonth,
        lateFeeRatePerMonth: profile.lateFeeRatePerMonth,
        isFullyPaid: false,
        settings,
      });
      setCpAmount(String(profile.netMonthlyFee));
      setCpInstallment("1");
      setCpLateFine(String(fineCalc.fineAmount));
    }
  };

  const openCollectModal = (profile: EnrichedFeeProfileDTO) => {
    // Pick earliest overdue month if any, otherwise current session month (or first unpaid)
    const defaultMonth =
      profile.ledger.overdueMonths[0]?.monthLabel ||
      profile.ledger.months.find((m) => m.monthLabel === currentMonthLabel)?.monthLabel ||
      profile.ledger.months.find((m) => m.status !== "PAID")?.monthLabel ||
      profile.ledger.months[0]?.monthLabel ||
      currentMonthLabel;

    setCollectModal(profile);
    setCpMonth(defaultMonth);
    applyMonthDefaults(profile, defaultMonth);
    setCpMode("CASH");
    setCpTxnRef("");
    setCpReceivedBy("");
    setCpRemarks("");
    setCpStatus(null);
    setIsCpSubmitting(false);
  };

  const handleSelectCollectMonth = (newMonth: string) => {
    setCpMonth(newMonth);
    setCpStatus(null);
    if (collectModal) {
      applyMonthDefaults(collectModal, newMonth);
    }
  };

  const handleCollectPayment = () => {
    if (!collectModal || isCpSubmitting || isCpPending) return;

    const amount = roundCurrency(parseFloat(cpAmount));
    const fine = roundCurrency(parseFloat(cpLateFine || "0"));
    const remaining = selectedCollectMonthRow?.remainingBalance ?? collectModal.netMonthlyFee;

    if (!cpReceivedBy.trim()) {
      setCpStatus({ ok: false, msg: "Cashier / Staff name (Received By) is required." });
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      setCpStatus({ ok: false, msg: "Payment amount must be greater than ₹0." });
      return;
    }
    if (isNaN(fine) || fine < 0) {
      setCpStatus({ ok: false, msg: "Late fine cannot be negative." });
      return;
    }
    if (collectModal.netMonthlyFee > 0 && remaining <= 0.005) {
      setCpStatus({ ok: false, msg: `${cpMonth} is already fully paid (₹0 remaining).` });
      return;
    }
    if (collectModal.netMonthlyFee > 0 && amount > remaining + 0.005) {
      setCpStatus({
        ok: false,
        msg: `Overpayment blocked: ${formatINR(amount)} exceeds remaining balance of ${formatINR(remaining)} for ${cpMonth}.`,
      });
      return;
    }

    setIsCpSubmitting(true);
    setCpStatus(null);

    startCpTransition(async () => {
      try {
        const payload: RecordFeePaymentPayload = {
          studentSrNumber: collectModal.studentSrNumber,
          feeProfileId: collectModal.id,
          sessionYear: collectModal.sessionYear,
          className: collectModal.className,
          monthCovered: cpMonth,
          installmentNumber: parseInt(cpInstallment, 10) || 1,
          installmentPaid: amount,
          lateFeeFine: fine,
          modeOfPayment: cpMode,
          transactionReference: cpTxnRef || undefined,
          paymentReceivedBy: cpReceivedBy.trim(),
          remarks: cpRemarks || undefined,
        };

        const res = await recordFeePayment(payload);
        if (res.success && res.payment) {
          const receiptNo = res.payment.receiptNumber;
          const studentName = collectModal.student.fullName;
          // Close modal immediately to make double-click duplicate submissions impossible
          setCollectModal(null);
          setCpStatus(null);
          setGlobalNotice({
            ok: true,
            msg: `Collected ${formatINR(res.payment.totalPaid)} from ${studentName} for ${res.payment.monthCovered} (Receipt: ${receiptNo}).`,
            receiptNumber: receiptNo,
          });
          router.refresh();
        } else {
          setCpStatus({ ok: false, msg: res.error || "Failed to record payment." });
          setIsCpSubmitting(false);
        }
      } catch (err) {
        setCpStatus({
          ok: false,
          msg: err instanceof Error ? err.message : "Unexpected error recording payment.",
        });
        setIsCpSubmitting(false);
      }
    });
  };

  // ── Save School Fee Settings (Director Only) ──
  const openSettingsModal = () => {
    setStSessionYear(settings.activeSessionYear);
    setStDueDay(String(settings.feeDueDayOfMonth));
    setStDueFollowing(settings.feeDueFollowingMonth);
    setStFinePerDay(String(settings.defaultLateFinePerDay));
    setStStatus(null);
    setSettingsModal(true);
  };

  const handleSaveSettings = () => {
    setStStatus(null);
    startStTransition(async () => {
      const res = await updateSchoolSettingsAction({
        activeSessionYear: stSessionYear,
        feeDueDayOfMonth: parseInt(stDueDay, 10) || 10,
        feeDueFollowingMonth: stDueFollowing,
        defaultLateFinePerDay: parseFloat(stFinePerDay) || 0,
      });
      if (res.success && res.settings) {
        setSettings(res.settings);
        setSettingsModal(false);
        setGlobalNotice({
          ok: true,
          msg: `School fee settings updated (Session: ${res.settings.activeSessionYear}, Due Day: ${res.settings.feeDueDayOfMonth}${
            res.settings.feeDueFollowingMonth ? " of following month" : " of same month"
          }).`,
        });
        router.refresh();
      } else {
        setStStatus({ ok: false, msg: res.error || "Failed to update settings." });
      }
    });
  };

  // ── Director Payment Status Change (Void / Bounce / Clear Cheque) ──
  const handleConfirmStatusUpdate = () => {
    if (!statusModal) return;
    const needsReason =
      statusModal.targetStatus === "VOIDED" || statusModal.targetStatus === "BOUNCED";
    if (needsReason && !statusReason.trim()) {
      setStatusError(`Please enter a mandatory reason to mark payment as ${statusModal.targetStatus}.`);
      return;
    }

    setStatusError(null);
    startStatusTransition(async () => {
      const res = await updateFeePaymentStatusAction({
        paymentId: statusModal.paymentId,
        status: statusModal.targetStatus,
        reason: statusReason.trim() || undefined,
      });
      if (res.success) {
        setStatusModal(null);
        setStatusReason("");
        setGlobalNotice({
          ok: true,
          msg: res.message || `Payment ${statusModal.receiptNumber} updated.`,
        });
        router.refresh();
      } else {
        setStatusError(res.error || "Failed to update payment status.");
      }
    });
  };

  return (
    <>
      {/* Global Feedback Banner */}
      {globalNotice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-bold ${
            globalNotice.ok
              ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
              : "bg-red-950/60 text-red-300 border-red-800/70"
          }`}
        >
          <div className="flex items-center gap-2">
            {globalNotice.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{globalNotice.msg}</span>
          </div>
          <div className="flex items-center gap-2">
            {globalNotice.receiptNumber && (
              <Link
                href={`/fees/receipt/${encodeURIComponent(globalNotice.receiptNumber)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black transition-colors"
              >
                <Receipt className="w-3.5 h-3.5" />
                Open &amp; Print Receipt
              </Link>
            )}
            <button
              type="button"
              onClick={() => setGlobalNotice(null)}
              className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Tab bar + controls */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Tabs */}
        <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-xl p-1 shrink-0">
          {(["profiles", "recent"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                activeTab === tab ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {tab === "profiles" ? "Student Fees" : `Recent Payments (${recentPayments.length})`}
            </button>
          ))}
        </div>

        {activeTab === "profiles" ? (
          <>
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by student name, SR number, class, session…"
                className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl pl-10 pr-4 py-2.5 text-sm outline-none focus:border-emerald-500/60 placeholder:text-zinc-600 transition-colors"
              />
            </div>
            <div className="flex gap-2 flex-wrap">
              {(["ALL", "OVERDUE", "PARTIAL", "PAID"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterView(f)}
                  className={`px-3 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                    filterView === f
                      ? f === "OVERDUE"
                        ? "bg-red-600 text-white border-red-500"
                        : f === "PARTIAL"
                        ? "bg-amber-600 text-white border-amber-500"
                        : "bg-emerald-600 text-white border-emerald-500"
                      : "bg-zinc-900 text-zinc-400 border-zinc-700 hover:border-zinc-500"
                  }`}
                >
                  {f === "ALL"
                    ? "All"
                    : f === "OVERDUE"
                    ? "⚠ Overdue"
                    : f === "PARTIAL"
                    ? "◔ Partial"
                    : "✓ Paid"}
                </button>
              ))}
              {isDirector && (
                <button
                  type="button"
                  onClick={openSettingsModal}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-amber-800/60 transition-colors cursor-pointer"
                  title="Configure Fee Due Day & Late Fine Rules (Director Only)"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Fee Settings</span>
                </button>
              )}
              <button
                type="button"
                onClick={openCreateProfileModal}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Profile
              </button>
            </div>
          </>
        ) : (
          isDirector && (
            <div className="ml-auto flex items-center">
              <button
                type="button"
                onClick={openSettingsModal}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-amber-800/60 transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                Fee Settings
              </button>
            </div>
          )
        )}
      </div>

      {/* ── PROFILES TAB ──────────────────────────────────────── */}
      {activeTab === "profiles" && (
        <>
          {filtered.length === 0 ? (
            <div className="text-center py-20 border border-dashed border-zinc-800 rounded-3xl space-y-3">
              <IndianRupee className="w-10 h-10 text-zinc-700 mx-auto" />
              <p className="text-sm font-bold text-zinc-400">No Fee Profiles Found</p>
              <p className="text-xs text-zinc-600">
                {search ? "Try a different search." : "Add a fee profile using the button above."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((profile) => {
                const isFrozen = FROZEN_STATUSES.has(profile.student.recordStatus);
                const { ledger } = profile;
                return (
                  <div
                    key={profile.id}
                    className={`bg-zinc-900/70 border rounded-2xl p-5 hover:border-zinc-600 transition-colors ${
                      isFrozen
                        ? "border-zinc-800/70 opacity-80"
                        : ledger.isOverdueNow
                        ? "border-red-800/60"
                        : "border-zinc-800"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex items-start gap-4">
                        {/* Avatar */}
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                            isFrozen
                              ? "bg-zinc-950 border-zinc-800"
                              : ledger.isOverdueNow
                              ? "bg-red-950/60 border-red-800/60"
                              : ledger.currentMonthPaid
                              ? "bg-emerald-950/60 border-emerald-800/60"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          {isFrozen ? (
                            <Lock className="w-4 h-4 text-zinc-500" />
                          ) : (
                            <User
                              className={`w-5 h-5 ${
                                ledger.isOverdueNow
                                  ? "text-red-400"
                                  : ledger.currentMonthPaid
                                  ? "text-emerald-400"
                                  : "text-zinc-400"
                              }`}
                            />
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-zinc-100 uppercase">
                              {profile.student.fullName}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800">
                              {profile.student.srNumber}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-zinc-800 text-zinc-300 border-zinc-700">
                              {profile.className}
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded border bg-zinc-950 text-zinc-400 border-zinc-800">
                              {profile.sessionYear}
                            </span>

                            {/* Status badge */}
                            {isFrozen ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-zinc-950 text-zinc-400 border-zinc-700 flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" />
                                Frozen ({profile.student.recordStatus.replace(/_/g, " ")})
                              </span>
                            ) : ledger.isOverdueNow ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-red-950/60 text-red-400 border-red-800/60 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                {ledger.overdueMonths.length} Overdue Month
                                {ledger.overdueMonths.length === 1 ? "" : "s"} ·{" "}
                                {formatINR(ledger.totalSuggestedLateFine)} fine
                              </span>
                            ) : ledger.currentMonthStatus === "PARTIAL" ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-950/60 text-amber-300 border-amber-800/60 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Partial ({formatINR(ledger.currentMonthRemaining)} left)
                              </span>
                            ) : ledger.currentMonthPaid ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-emerald-950/60 text-emerald-400 border-emerald-800/60 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                Paid ({ledger.currentMonthLabel.split(" ")[0]})
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-amber-950/60 text-amber-400 border-amber-800/60 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Due ({formatINR(ledger.currentMonthRemaining)})
                              </span>
                            )}
                          </div>

                          {/* Fee details */}
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                            <span>
                              <span className="text-zinc-600">Base:</span>{" "}
                              {formatINR(profile.baseMonthlyFee)}/mo
                            </span>
                            {profile.hasConcession && (
                              <span className="text-cyan-400">
                                <Tag className="w-3 h-3 inline mr-0.5" />
                                {profile.concessionType?.replace(/_/g, " ")}
                                {profile.concessionPercentage
                                  ? ` (${profile.concessionPercentage}%)`
                                  : ""}
                                {profile.concessionAmount
                                  ? ` (${formatINR(profile.concessionAmount)})`
                                  : ""}
                              </span>
                            )}
                            <span>
                              <span className="text-zinc-600">Net:</span>{" "}
                              <span className="font-bold text-zinc-200">
                                {formatINR(profile.netMonthlyFee)}/mo
                              </span>
                            </span>
                            {profile.openingArrears > 0 && (
                              <span>
                                <span className="text-zinc-600">Opening Arrears:</span>{" "}
                                <span className="font-mono text-amber-300">
                                  {formatINR(profile.openingArrears)}
                                </span>
                              </span>
                            )}
                            <span>
                              <span className="text-zinc-600">Collected:</span>{" "}
                              <span className="font-mono text-emerald-400">
                                {formatINR(ledger.totalCollected)}
                              </span>
                            </span>
                            <span>
                              <span className="text-zinc-600">Pending (YTD):</span>{" "}
                              <span
                                className={`font-mono font-bold ${
                                  ledger.totalPendingBalance > 0
                                    ? "text-rose-400"
                                    : "text-emerald-400"
                                }`}
                              >
                                {formatINR(ledger.totalPendingBalance)}
                              </span>
                            </span>
                          </div>

                          {ledger.overdueMonths.length > 0 && !isFrozen && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {ledger.overdueMonths.slice(0, 5).map((m) => (
                                <span
                                  key={m.monthLabel}
                                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-950/50 text-red-300 border border-red-900/60"
                                >
                                  {m.monthLabel}: {formatINR(m.remainingBalance)}
                                </span>
                              ))}
                              {ledger.overdueMonths.length > 5 && (
                                <span className="text-[10px] font-mono text-red-400 px-1 py-0.5">
                                  +{ledger.overdueMonths.length - 5} more
                                </span>
                              )}
                            </div>
                          )}

                          {profile.feeRemarks && (
                            <p className="text-[11px] text-zinc-500 italic flex items-center gap-1">
                              <MessageSquare className="w-3 h-3" /> {profile.feeRemarks}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {!isFrozen && (
                          <>
                            <button
                              type="button"
                              onClick={() => openCollectModal(profile)}
                              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-400 border border-emerald-800/60 transition-colors cursor-pointer"
                            >
                              <IndianRupee className="w-3.5 h-3.5" />
                              Collect Fee
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProfileModal(profile)}
                              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-amber-950/50 hover:bg-amber-900/50 text-amber-300 border border-amber-800/60 transition-colors cursor-pointer"
                              title="Edit Fee Structure, Arrears & Concessions"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setHistoryModal(profile)}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          History ({profile.payments.length})
                        </button>
                        <Link
                          href={`/students/${encodeURIComponent(profile.studentSrNumber)}`}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-zinc-950 hover:bg-zinc-900 text-zinc-400 border border-zinc-800 transition-colors"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                          Profile
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── RECENT PAYMENTS TAB ───────────────────────────────── */}
      {activeTab === "recent" && (
        <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl overflow-hidden">
          {recentPayments.length === 0 ? (
            <div className="text-center py-16 space-y-2">
              <Receipt className="w-8 h-8 text-zinc-700 mx-auto" />
              <p className="text-sm text-zinc-400 font-bold">No Payments Recorded Yet</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-500 bg-zinc-950/60">
                    <th className="py-3 px-4 font-semibold">Receipt #</th>
                    <th className="py-3 px-4 font-semibold">Student</th>
                    <th className="py-3 px-4 font-semibold">Month</th>
                    <th className="py-3 px-4 font-semibold">Amount</th>
                    <th className="py-3 px-4 font-semibold">Fine</th>
                    <th className="py-3 px-4 font-semibold">Total</th>
                    <th className="py-3 px-4 font-semibold">Mode</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Date</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {recentPayments.map((p) => {
                    const isReversed = p.status === "VOIDED" || p.status === "BOUNCED";
                    return (
                      <tr
                        key={p.id}
                        className={`hover:bg-zinc-800/40 transition-colors ${
                          isReversed ? "opacity-60" : ""
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono font-bold text-emerald-400">
                          <span className={isReversed ? "line-through text-zinc-500" : ""}>
                            {p.receiptNumber}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-zinc-100 uppercase">{p.studentFullName}</div>
                          <div className="text-[10px] font-mono text-zinc-500">
                            {p.studentSrNumber} · {p.className}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-zinc-300">
                          {p.monthCovered}
                          <span className="text-[10px] text-zinc-500 ml-1">#{p.installmentNumber}</span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-zinc-200">
                          {formatINR(p.installmentPaid)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-red-400">
                          {p.lateFeeFine > 0 ? formatINR(p.lateFeeFine) : "—"}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold text-zinc-100">
                          <span className={isReversed ? "line-through text-zinc-500" : ""}>
                            {formatINR(p.totalPaid)}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-zinc-800 text-zinc-300 border-zinc-700">
                            {p.modeOfPayment}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="space-y-0.5">
                            <PaymentStatusBadge status={p.status} />
                            {p.voidReason && (
                              <p className="text-[10px] text-rose-400 max-w-[140px] truncate" title={p.voidReason}>
                                {p.voidReason}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-zinc-500 font-mono text-[11px]">
                          {formatDate(p.paymentDate)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isDirector && p.status === "PENDING_CLEARANCE" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStatusModal({
                                    paymentId: p.id,
                                    receiptNumber: p.receiptNumber,
                                    currentStatus: p.status,
                                    targetStatus: "PAID",
                                  });
                                  setStatusReason("");
                                  setStatusError(null);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/60 cursor-pointer"
                                title="Mark Cheque Cleared (PAID)"
                              >
                                <Check className="w-3 h-3" />
                                Clear
                              </button>
                            )}
                            {isDirector && p.status !== "VOIDED" && p.status !== "BOUNCED" && (
                              <>
                                {p.modeOfPayment === "CHEQUE" && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStatusModal({
                                        paymentId: p.id,
                                        receiptNumber: p.receiptNumber,
                                        currentStatus: p.status,
                                        targetStatus: "BOUNCED",
                                      });
                                      setStatusReason("");
                                      setStatusError(null);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-800/60 cursor-pointer"
                                    title="Mark Cheque Bounced"
                                  >
                                    Bounce
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStatusModal({
                                      paymentId: p.id,
                                      receiptNumber: p.receiptNumber,
                                      currentStatus: p.status,
                                      targetStatus: "VOIDED",
                                    });
                                    setStatusReason("");
                                    setStatusError(null);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 border border-rose-800/60 cursor-pointer"
                                  title="Void Payment (Director Only)"
                                >
                                  <Ban className="w-3 h-3" />
                                  Void
                                </button>
                              </>
                            )}
                            <Link
                              href={`/fees/receipt/${encodeURIComponent(p.receiptNumber)}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/60 transition-colors"
                            >
                              <Receipt className="w-3 h-3" />
                              Slip
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════
           CREATE / EDIT FEE PROFILE MODAL
         ══════════════════════════════════════════════════════════ */}
      {profileModalMode && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center">
                  <IndianRupee className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">
                    {profileModalMode === "edit" ? "Edit Fee Profile" : "Set Up Fee Profile"}
                  </h2>
                  <p className="text-[10px] text-zinc-500">
                    {profileModalMode === "edit" && editingProfile
                      ? `${editingProfile.student.fullName} (${editingProfile.studentSrNumber}) · ${editingProfile.sessionYear}`
                      : "Define session monthly fee, opening arrears, concessions & billing notes"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileModalMode(null);
                  setEditingProfile(null);
                }}
                className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* Session Year & Student */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Academic Session <span className="text-red-400">*</span>
                  </label>
                  <input
                    value={pfSessionYear}
                    onChange={(e) => setPfSessionYear(e.target.value)}
                    disabled={profileModalMode === "edit"}
                    placeholder="2026-2027"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:border-emerald-500/60 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">Class</label>
                  <input
                    value={pfClassName}
                    onChange={(e) => setPfClassName(e.target.value)}
                    placeholder="Auto-resolved from student"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {profileModalMode === "create" && (
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Active Student <span className="text-red-400">*</span>
                  </label>
                  <select
                    value={pfSR}
                    onChange={(e) => {
                      const sr = e.target.value;
                      setPfSR(sr);
                      const st = allStudents.find((s) => s.srNumber === sr);
                      if (st) setPfClassName(st.resolvedClass);
                    }}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  >
                    <option value="">— Select Active Student —</option>
                    {studentsWithoutProfileForSession.map((s) => (
                      <option key={s.srNumber} value={s.srNumber}>
                        {s.fullName} ({s.srNumber}) — {s.resolvedClass}
                      </option>
                    ))}
                  </select>
                  {studentsWithoutProfileForSession.length === 0 && (
                    <p className="text-xs text-amber-400 mt-1">
                      All active students already have fee profiles for {pfSessionYear}.
                    </p>
                  )}
                </div>
              )}

              {/* Base fee, Opening Arrears, Late Fine Rate */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Monthly Fee (₹) <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={pfBaseFee}
                    onChange={(e) => setPfBaseFee(e.target.value)}
                    placeholder="2000"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:border-emerald-500/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Opening Arrears (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={pfOpeningArrears}
                    onChange={(e) => setPfOpeningArrears(e.target.value)}
                    placeholder="0"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:border-emerald-500/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Late Fine / Mo (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={pfLateFeeRate}
                    onChange={(e) => setPfLateFeeRate(e.target.value)}
                    placeholder="100"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {/* Concession toggle */}
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pfHasConcession}
                    onChange={(e) => setPfHasConcession(e.target.checked)}
                    className="w-4 h-4 rounded bg-zinc-800 border-zinc-600 text-emerald-500 focus:ring-emerald-500"
                  />
                  <div className="flex items-center gap-2">
                    <Percent className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="text-xs font-bold text-zinc-200">Apply Concession</span>
                  </div>
                </label>

                {pfHasConcession && (
                  <div className="space-y-3 pt-2 border-t border-zinc-800">
                    <div>
                      <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                        Concession Type
                      </label>
                      <select
                        value={pfConcessionType}
                        onChange={(e) => setPfConcessionType(e.target.value)}
                        className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-cyan-500/60"
                      >
                        {CONCESSION_TYPES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                          Discount % (0–100)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={pfConcessionPct}
                          onChange={(e) => {
                            setPfConcessionPct(e.target.value);
                            setPfConcessionAmt("");
                          }}
                          placeholder="e.g. 25"
                          className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-cyan-500/60"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                          OR Flat ₹ Off
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={pfConcessionAmt}
                          onChange={(e) => {
                            setPfConcessionAmt(e.target.value);
                            setPfConcessionPct("");
                          }}
                          placeholder="e.g. 500"
                          className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-cyan-500/60"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-zinc-400 mb-1.5">Reason</label>
                      <input
                        value={pfConcessionReason}
                        onChange={(e) => setPfConcessionReason(e.target.value)}
                        placeholder="Justification for concession"
                        className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-cyan-500/60"
                      />
                    </div>
                    {/* Live preview */}
                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-3 text-xs flex items-center justify-between">
                      <span className="text-zinc-400">Effective Net Monthly Fee:</span>
                      <span className="font-bold text-emerald-400 font-mono">
                        {formatINR(liveProfilePreview.netMonthlyFee)}/mo
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Remarks */}
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  Fee Remarks (optional)
                </label>
                <textarea
                  value={pfRemarks}
                  onChange={(e) => setPfRemarks(e.target.value)}
                  rows={2}
                  placeholder="Billing commitments, special notes…"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60 resize-none placeholder:text-zinc-600"
                />
              </div>

              {pfStatus && (
                <div
                  className={`flex items-center gap-2 text-xs font-bold px-3 py-2.5 rounded-xl border ${
                    pfStatus.ok
                      ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                      : "bg-red-950/60 text-red-400 border-red-800/60"
                  }`}
                >
                  {pfStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  {pfStatus.msg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => {
                  setProfileModalMode(null);
                  setEditingProfile(null);
                }}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={isPfPending || !pfSR}
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl border border-emerald-500 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isPfPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {isPfPending
                  ? "Saving…"
                  : profileModalMode === "edit"
                  ? "Update Profile"
                  : "Create Profile"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════
           COLLECT FEE MODAL
         ══════════════════════════════════════════════════════════ */}
      {collectModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center">
                  <Banknote className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">Collect Fee Payment</h2>
                  <p className="text-[10px] text-zinc-500 uppercase">
                    {collectModal.student.fullName} · {collectModal.studentSrNumber} · Net:{" "}
                    {formatINR(collectModal.netMonthlyFee)}/mo
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isCpSubmitting}
                onClick={() => setCollectModal(null)}
                className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* Selected Month Balance Breakdown */}
              {selectedCollectMonthRow && (
                <div
                  className={`rounded-xl p-3.5 border text-xs space-y-2 ${
                    selectedCollectMonthRow.status === "PAID"
                      ? "bg-emerald-950/40 border-emerald-800/60"
                      : selectedCollectMonthRow.isOverdue
                      ? "bg-red-950/40 border-red-800/60"
                      : "bg-zinc-950 border-zinc-800"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-zinc-200">
                      {selectedCollectMonthRow.monthLabel} Ledger
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      Due: {formatDate(selectedCollectMonthRow.dueDateIso)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-zinc-900/70 rounded-lg p-2">
                      <p className="text-[10px] text-zinc-500">Monthly Fee</p>
                      <p className="font-mono font-bold text-zinc-200">
                        {formatINR(selectedCollectMonthRow.expectedAmount)}
                      </p>
                    </div>
                    <div className="bg-zinc-900/70 rounded-lg p-2">
                      <p className="text-[10px] text-zinc-500">Paid So Far</p>
                      <p className="font-mono font-bold text-emerald-400">
                        {formatINR(selectedCollectMonthRow.paidAmount)}
                      </p>
                    </div>
                    <div className="bg-zinc-900/70 rounded-lg p-2">
                      <p className="text-[10px] text-zinc-500">Remaining</p>
                      <p
                        className={`font-mono font-bold ${
                          selectedCollectMonthRow.remainingBalance > 0
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}
                      >
                        {formatINR(selectedCollectMonthRow.remainingBalance)}
                      </p>
                    </div>
                  </div>
                  {selectedCollectMonthRow.isOverdue && (
                    <p className="text-[11px] text-red-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Overdue by {selectedCollectMonthRow.daysOverdue} day
                      {selectedCollectMonthRow.daysOverdue === 1 ? "" : "s"} · Suggested fine{" "}
                      <strong>{formatINR(selectedCollectMonthRow.suggestedLateFine)}</strong>{" "}
                      (adjustable/waivable below).
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Month ({collectModal.sessionYear}) <span className="text-red-400">*</span>
                  </label>
                  <select
                    value={cpMonth}
                    onChange={(e) => handleSelectCollectMonth(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  >
                    {collectMonthOptions.map((m) => {
                      const row = collectModal.ledger.months.find((r) => r.monthLabel === m);
                      const suffix =
                        row?.status === "PAID"
                          ? " ✓ Paid"
                          : row?.status === "PARTIAL"
                          ? ` ◔ ${formatINR(row.remainingBalance)} left`
                          : row?.isOverdue
                          ? " ⚠ Overdue"
                          : "";
                      return (
                        <option key={m} value={m}>
                          {m}
                          {suffix}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">Installment #</label>
                  <select
                    value={cpInstallment}
                    onChange={(e) => setCpInstallment(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        Installment {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Amount (₹) <span className="text-red-400">*</span>
                  </label>
                  <div className="relative">
                    <IndianRupee className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                    <input
                      type="number"
                      min="1"
                      max={selectedCollectMonthRow?.remainingBalance || undefined}
                      step="1"
                      value={cpAmount}
                      onChange={(e) => setCpAmount(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl pl-10 pr-4 py-2.5 text-sm font-mono outline-none focus:border-emerald-500/60"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Late Fine (₹)
                    {selectedCollectMonthRow?.isOverdue && (
                      <span className="text-red-400 ml-1">· waivable</span>
                    )}
                  </label>
                  <div className="relative">
                    <AlertTriangle className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-500/60" />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={cpLateFine}
                      onChange={(e) => setCpLateFine(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl pl-10 pr-4 py-2.5 text-sm font-mono outline-none focus:border-red-500/60"
                    />
                  </div>
                </div>
              </div>

              {/* Live total preview */}
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Total to be collected:</span>
                <span className="font-bold font-mono text-lg text-emerald-400">
                  {formatINR(
                    roundCurrency(
                      Math.max(0, parseFloat(cpAmount) || 0) +
                        Math.max(0, parseFloat(cpLateFine) || 0)
                    )
                  )}
                </span>
              </div>

              {/* Payment mode */}
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">Payment Mode</label>
                <div className="grid grid-cols-4 gap-2">
                  {PAYMENT_MODES.map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.value}
                        type="button"
                        onClick={() => setCpMode(mode.value)}
                        className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          cpMode === mode.value
                            ? "bg-emerald-950/60 border-emerald-700 text-emerald-400"
                            : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-600"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
                {cpMode === "CHEQUE" && (
                  <p className="text-[10px] text-amber-300 mt-1.5">
                    Cheque payments are recorded as <strong>PENDING CLEARANCE</strong> until cleared by the Director.
                  </p>
                )}
              </div>

              {cpMode !== "CASH" && (
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    {cpMode === "UPI"
                      ? "UPI UTR / Transaction ID"
                      : cpMode === "CHEQUE"
                      ? "Cheque Number"
                      : "Transfer Reference"}
                  </label>
                  <input
                    value={cpTxnRef}
                    onChange={(e) => setCpTxnRef(e.target.value)}
                    placeholder="Reference number…"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  Payment Received By <span className="text-red-400">*</span>
                </label>
                <input
                  value={cpReceivedBy}
                  onChange={(e) => setCpReceivedBy(e.target.value)}
                  placeholder="Cashier / Staff name"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  Remarks (optional)
                </label>
                <input
                  value={cpRemarks}
                  onChange={(e) => setCpRemarks(e.target.value)}
                  placeholder="Any notes for this payment…"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                />
              </div>

              {cpStatus && (
                <div
                  className={`flex items-center gap-2 text-xs font-bold px-3 py-2.5 rounded-xl border ${
                    cpStatus.ok
                      ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                      : "bg-red-950/60 text-red-400 border-red-800/60"
                  }`}
                >
                  {cpStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  {cpStatus.msg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                disabled={isCpSubmitting || isCpPending}
                onClick={() => setCollectModal(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 transition-colors cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCollectPayment}
                disabled={
                  isCpSubmitting ||
                  isCpPending ||
                  (selectedCollectMonthRow?.status === "PAID" && collectModal.netMonthlyFee > 0)
                }
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl border border-emerald-500 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isCpSubmitting || isCpPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Receipt className="w-4 h-4" />
                )}
                {isCpSubmitting || isCpPending ? "Recording…" : "Collect & Generate Receipt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════
           PAYMENT HISTORY MODAL
         ══════════════════════════════════════════════════════════ */}
      {historyModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl shadow-2xl w-full max-w-3xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-blue-950/60 border border-blue-800/60 flex items-center justify-center">
                  <CalendarClock className="w-4 h-4 text-blue-400" />
                </div>
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">
                    Payment History &amp; Ledger ({historyModal.sessionYear})
                  </h2>
                  <p className="text-[10px] text-zinc-500 uppercase">
                    {historyModal.student.fullName} · {historyModal.student.srNumber} ·{" "}
                    {historyModal.className}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 max-h-[75vh] overflow-y-auto space-y-5">
              {/* Profile summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-center">
                  <p className="text-[10px] text-zinc-500">Net Monthly</p>
                  <p className="font-bold text-sm text-zinc-100 font-mono">
                    {formatINR(historyModal.netMonthlyFee)}
                  </p>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-center">
                  <p className="text-[10px] text-zinc-500">YTD Expected</p>
                  <p className="font-bold text-sm text-blue-300 font-mono">
                    {formatINR(historyModal.ledger.ytdExpectedFee)}
                  </p>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-center">
                  <p className="text-[10px] text-zinc-500">Collected</p>
                  <p className="font-bold text-sm text-emerald-400 font-mono">
                    {formatINR(historyModal.ledger.totalCollected)}
                  </p>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-center">
                  <p className="text-[10px] text-zinc-500">Pending (YTD)</p>
                  <p
                    className={`font-bold text-sm font-mono ${
                      historyModal.ledger.totalPendingBalance > 0
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {formatINR(historyModal.ledger.totalPendingBalance)}
                  </p>
                </div>
              </div>

              {historyModal.payments.length === 0 ? (
                <div className="text-center py-10 border border-dashed border-zinc-800 rounded-2xl">
                  <Receipt className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
                  <p className="text-sm text-zinc-400 font-bold">No payments recorded yet</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-800 text-zinc-500">
                        <th className="py-2 px-2.5 font-semibold">Receipt</th>
                        <th className="py-2 px-2.5 font-semibold">Month</th>
                        <th className="py-2 px-2.5 font-semibold">Paid</th>
                        <th className="py-2 px-2.5 font-semibold">Fine</th>
                        <th className="py-2 px-2.5 font-semibold">Total</th>
                        <th className="py-2 px-2.5 font-semibold">Status</th>
                        <th className="py-2 px-2.5 font-semibold">Date</th>
                        <th className="py-2 px-2.5 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {historyModal.payments.map((p) => {
                        const isReversed = p.status === "VOIDED" || p.status === "BOUNCED";
                        return (
                          <tr
                            key={p.id}
                            className={`hover:bg-zinc-800/40 transition-colors ${
                              isReversed ? "opacity-60" : ""
                            }`}
                          >
                            <td className="py-2 px-2.5 font-mono font-bold text-emerald-400 text-[11px]">
                              <span className={isReversed ? "line-through text-zinc-500" : ""}>
                                {p.receiptNumber}
                              </span>
                            </td>
                            <td className="py-2 px-2.5 text-zinc-300">
                              {p.monthCovered} <span className="text-[10px] text-zinc-500">#{p.installmentNumber}</span>
                            </td>
                            <td className="py-2 px-2.5 font-mono text-zinc-200">
                              {formatINR(p.installmentPaid)}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-red-400">
                              {p.lateFeeFine > 0 ? formatINR(p.lateFeeFine) : "—"}
                            </td>
                            <td className="py-2 px-2.5 font-mono font-bold text-zinc-100">
                              <span className={isReversed ? "line-through text-zinc-500" : ""}>
                                {formatINR(p.totalPaid)}
                              </span>
                            </td>
                            <td className="py-2 px-2.5">
                              <PaymentStatusBadge status={p.status} />
                              {p.voidReason && (
                                <p className="text-[10px] text-rose-400 mt-0.5 max-w-[140px] truncate" title={p.voidReason}>
                                  {p.voidReason}
                                </p>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-zinc-500 font-mono text-[11px]">
                              {formatDate(p.paymentDate)}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {isDirector && p.status === "PENDING_CLEARANCE" && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStatusModal({
                                        paymentId: p.id,
                                        receiptNumber: p.receiptNumber,
                                        currentStatus: p.status,
                                        targetStatus: "PAID",
                                      });
                                      setStatusReason("");
                                      setStatusError(null);
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/60 cursor-pointer"
                                  >
                                    Clear
                                  </button>
                                )}
                                {isDirector && !isReversed && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStatusModal({
                                        paymentId: p.id,
                                        receiptNumber: p.receiptNumber,
                                        currentStatus: p.status,
                                        targetStatus: p.modeOfPayment === "CHEQUE" ? "BOUNCED" : "VOIDED",
                                      });
                                      setStatusReason("");
                                      setStatusError(null);
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-bold rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 border border-rose-800/60 cursor-pointer"
                                  >
                                    {p.modeOfPayment === "CHEQUE" ? "Bounce" : "Void"}
                                  </button>
                                )}
                                <Link
                                  href={`/fees/receipt/${encodeURIComponent(p.receiptNumber)}`}
                                  target="_blank"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/60 transition-colors"
                                >
                                  <Receipt className="w-2.5 h-2.5" />
                                  Slip
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════
           DIRECTOR SCHOOL FEE SETTINGS MODAL
         ══════════════════════════════════════════════════════════ */}
      {settingsModal && isDirector && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-amber-800/60 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <Settings className="w-4 h-4 text-amber-400" />
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">School Fee Settings</h2>
                  <p className="text-[10px] text-zinc-500">Director Executive Configuration</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsModal(false)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-zinc-400 mb-1.5">Active Academic Session</label>
                <input
                  value={stSessionYear}
                  onChange={(e) => setStSessionYear(e.target.value)}
                  placeholder="2026-2027"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 font-mono text-sm outline-none focus:border-amber-500/60"
                />
              </div>

              <div>
                <label className="block font-bold text-zinc-400 mb-1.5">
                  Monthly Fee Due Day (1–31)
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={stDueDay}
                  onChange={(e) => setStDueDay(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 font-mono text-sm outline-none focus:border-amber-500/60"
                />
              </div>

              <label className="flex items-start gap-3 bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stDueFollowing}
                  onChange={(e) => setStDueFollowing(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded bg-zinc-800 border-zinc-600 text-amber-500"
                />
                <div>
                  <span className="font-bold text-zinc-200 block">
                    Due in Following Month (Grace Period)
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    When checked, April fee is due on day {stDueDay || 10} of May. When unchecked, it is due on day {stDueDay || 10} of April.
                  </span>
                </div>
              </label>

              <div>
                <label className="block font-bold text-zinc-400 mb-1.5">
                  Default Late Fine Per Day (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={stFinePerDay}
                  onChange={(e) => setStFinePerDay(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 font-mono text-sm outline-none focus:border-amber-500/60"
                />
                <p className="text-[10px] text-zinc-500 mt-1">
                  Set to <strong>0</strong> to use each student profile&apos;s monthly late fine rate (default ₹100/month).
                </p>
              </div>

              {stStatus && (
                <div
                  className={`flex items-center gap-2 font-bold px-3 py-2.5 rounded-xl border ${
                    stStatus.ok
                      ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                      : "bg-red-950/60 text-red-400 border-red-800/60"
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {stStatus.msg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setSettingsModal(false)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isStPending}
                onClick={handleSaveSettings}
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isStPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════
           DIRECTOR PAYMENT VOID / BOUNCE / CLEARANCE MODAL
         ══════════════════════════════════════════════════════════ */}
      {statusModal && isDirector && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-rose-800/60 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div>
                <h2 className="font-bold text-zinc-100 text-sm">
                  {statusModal.targetStatus === "PAID"
                    ? "Mark Cheque Cleared (PAID)"
                    : statusModal.targetStatus === "BOUNCED"
                    ? "Mark Payment as Bounced"
                    : "Void Fee Payment"}
                </h2>
                <p className="text-[10px] font-mono text-zinc-500">
                  Receipt: {statusModal.receiptNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatusModal(null)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-zinc-300 leading-relaxed">
                {statusModal.targetStatus === "PAID"
                  ? "Confirming cheque clearance will mark this receipt as PAID & VERIFIED."
                  : `Marking this receipt as ${statusModal.targetStatus} immediately reverses its credit from the student's ledger and restores the monthly balance due.`}
              </p>

              <div>
                <label className="block font-bold text-zinc-400 mb-1.5">
                  {statusModal.targetStatus === "PAID"
                    ? "Clearance Note (optional)"
                    : "Mandatory Reason"}
                  {statusModal.targetStatus !== "PAID" && (
                    <span className="text-red-400 ml-1">*</span>
                  )}
                </label>
                <textarea
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  rows={2}
                  placeholder={
                    statusModal.targetStatus === "PAID"
                      ? "Bank clearance confirmation reference…"
                      : "e.g. Duplicate entry, Cheque dishonored (insufficient funds)…"
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-rose-500/60 resize-none"
                />
              </div>

              {statusError && (
                <div className="flex items-center gap-2 font-bold px-3 py-2.5 rounded-xl border bg-red-950/60 text-red-400 border-red-800/60">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {statusError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setStatusModal(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isStatusPending}
                onClick={handleConfirmStatusUpdate}
                className={`flex items-center gap-2 px-5 py-2 text-xs font-bold text-white rounded-xl transition-colors disabled:opacity-50 cursor-pointer ${
                  statusModal.targetStatus === "PAID"
                    ? "bg-emerald-600 hover:bg-emerald-500"
                    : "bg-rose-600 hover:bg-rose-500"
                }`}
              >
                {isStatusPending && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm {statusModal.targetStatus}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
