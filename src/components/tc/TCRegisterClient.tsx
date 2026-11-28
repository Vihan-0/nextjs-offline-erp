"use client";

import React, { useState, useTransition, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Plus,
  FileText,
  CheckCircle2,
  Clock,
  ChevronRight,
  X,
  Save,
  Loader2,
  AlertCircle,
  AlertTriangle,
  User,
  PenLine,
  ReceiptText,
  BookOpen,
  Download,
  Upload,
  Eye,
  Ban,
  Filter,
} from "lucide-react";
import {
  issueTransferCertificate,
  updateTCReceiverDetails,
  uploadScannedTCDocumentAction,
  cancelTransferCertificateAction,
  type IssueTCPayload,
  type TCRegisterRecordDTO,
  type EligibleTCStudentDTO,
} from "@/actions/tcActions";
import {
  getStudentPendingFeeSummary,
  type StudentPendingFeeSummary,
} from "@/actions/feeActions";
import { getEnclosureUrl } from "@/lib/enclosures";

interface TCRegisterClientProps {
  tcRecords: TCRegisterRecordDTO[];
  eligibleStudents: EligibleTCStudentDTO[];
  isDirector: boolean;
}

function formatDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

const CONDUCT_OPTIONS = ["Excellent", "Very Good", "Good", "Satisfactory", "Fair"];
const REASON_OPTIONS = [
  "Passed Higher Secondary / Matriculation",
  "Parent Transfer",
  "Admission in Another School",
  "Migration to Another City",
  "Family Reason",
  "Other",
];
const RELATION_OPTIONS = ["Father", "Mother", "Guardian", "Self", "Relative"];

export function TCRegisterClient({
  tcRecords: initialRecords,
  eligibleStudents,
  isDirector,
}: TCRegisterClientProps) {
  const router = useRouter();
  const [records, setRecords] = useState<TCRegisterRecordDTO[]>(initialRecords);

  useEffect(() => {
    setRecords(initialRecords);
  }, [initialRecords]);

  // Filters
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [classFilter, setClassFilter] = useState("ALL");
  const [tcStatusFilter, setTcStatusFilter] = useState<"ALL" | "ISSUED" | "CANCELLED">("ALL");
  const [receiverFilter, setReceiverFilter] = useState<"ALL" | "SIGNED" | "PENDING_COLLECTION">("ALL");

  // Top feedback banner
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Issue TC modal
  const [issuingModal, setIssuingModal] = useState(false);
  const [selectedSR, setSelectedSR] = useState("");
  const [customTcNumber, setCustomTcNumber] = useState("");
  const [leavingClass, setLeavingClass] = useState("");
  const [leavingDate, setLeavingDate] = useState(new Date().toISOString().split("T")[0]);
  const [promotedTo, setPromotedTo] = useState("");
  const [feeDuesStatus, setFeeDuesStatus] = useState("NIL (All Dues Cleared)");
  const [issuedBy, setIssuedBy] = useState("Principal");
  const [reason, setReason] = useState(REASON_OPTIONS[0]);
  const [conduct, setConduct] = useState("Good");
  const [tcRemarks, setTcRemarks] = useState("");
  const [allowFeeOverride, setAllowFeeOverride] = useState(false);
  const [feeSummary, setFeeSummary] = useState<StudentPendingFeeSummary | null>(null);
  const [loadingFees, setLoadingFees] = useState(false);
  const [issueStatus, setIssueStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Receiver modal
  const [receiverModal, setReceiverModal] = useState<TCRegisterRecordDTO | null>(null);
  const [receivedByName, setReceivedByName] = useState("");
  const [receivedByRelation, setReceivedByRelation] = useState("Father");
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().split("T")[0]);
  const [receiverStatus, setReceiverStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isReceiverPending, startReceiverTransition] = useTransition();

  // Upload scanned TC state
  const [uploadingTcId, setUploadingTcId] = useState<string | null>(null);

  // Director Cancel TC modal
  const [cancelModal, setCancelModal] = useState<TCRegisterRecordDTO | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelPending, startCancelTransition] = useTransition();

  // Distinct dropdown filter options
  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    records.forEach((r) => {
      const y = new Date(r.leavingDate).getFullYear();
      if (!isNaN(y)) yrs.add(String(y));
    });
    return Array.from(yrs).sort((a, b) => Number(b) - Number(a));
  }, [records]);

  const availableClasses = useMemo(() => {
    const cls = new Set<string>();
    records.forEach((r) => {
      if (r.leavingClass) cls.add(r.leavingClass);
    });
    return Array.from(cls).sort();
  }, [records]);

  // Multi-criteria filtering
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      const matchesSearch =
        !q ||
        r.studentName.toLowerCase().includes(q) ||
        r.student.fullName.toLowerCase().includes(q) ||
        r.tcNumber.toLowerCase().includes(q) ||
        r.studentSrNumber.toLowerCase().includes(q) ||
        r.fatherName.toLowerCase().includes(q) ||
        (r.leavingClass && r.leavingClass.toLowerCase().includes(q)) ||
        (r.yearsStudied && r.yearsStudied.toLowerCase().includes(q));

      const yr = String(new Date(r.leavingDate).getFullYear());
      const matchesYear = yearFilter === "ALL" || yr === yearFilter;
      const matchesClass = classFilter === "ALL" || r.leavingClass === classFilter;
      const matchesTcStatus = tcStatusFilter === "ALL" || r.status === tcStatusFilter;
      const matchesReceiver =
        receiverFilter === "ALL" || r.receiptSignatureStatus === receiverFilter;

      return matchesSearch && matchesYear && matchesClass && matchesTcStatus && matchesReceiver;
    });
  }, [records, search, yearFilter, classFilter, tcStatusFilter, receiverFilter]);

  // Live Fee Lookup whenever a student is selected in Issue TC Modal
  const handleSelectStudentForTC = async (sr: string) => {
    setSelectedSR(sr);
    setIssueStatus(null);
    setAllowFeeOverride(false);
    setFeeSummary(null);

    if (!sr) {
      setLeavingClass("");
      setFeeDuesStatus("NIL (All Dues Cleared)");
      return;
    }

    const st = eligibleStudents.find((s) => s.srNumber === sr);
    if (st) {
      setLeavingClass(st.currentClass);
    }

    setLoadingFees(true);
    try {
      const summary = await getStudentPendingFeeSummary(sr);
      setFeeSummary(summary);
      setFeeDuesStatus(
        summary.hasPendingDues ? summary.feeDuesStatusLabel : "NIL (All Dues Cleared)"
      );
    } catch {
      setFeeDuesStatus("NIL (All Dues Cleared)");
    } finally {
      setLoadingFees(false);
    }
  };

  // ── Handle Issue TC (Handles BOTH Director immediate & Staff staged cleanly) ──
  const handleIssueTC = () => {
    if (!selectedSR || !leavingClass.trim() || !leavingDate) {
      setIssueStatus({ ok: false, msg: "Please fill in all required fields." });
      return;
    }
    if (feeSummary?.hasPendingDues && !allowFeeOverride) {
      setIssueStatus({
        ok: false,
        msg: "Unpaid fee dues detected. Please confirm the override checkbox before proceeding.",
      });
      return;
    }

    setIssueStatus(null);
    startTransition(async () => {
      const payload: IssueTCPayload = {
        studentSrNumber: selectedSR,
        leavingClass: leavingClass.trim(),
        leavingDate,
        tcNumber: customTcNumber.trim() || undefined,
        promotedTo: promotedTo.trim() || undefined,
        feeDuesStatus: feeDuesStatus.trim() || "NIL (All Dues Cleared)",
        issuedBy: issuedBy.trim() || "Principal",
        reasonForLeaving: reason,
        conduct,
        remarks: tcRemarks.trim() || undefined,
        allowPendingFeesOverride: allowFeeOverride,
      };

      const res = await issueTransferCertificate(payload);
      if (res.success) {
        setIssuingModal(false);
        setSelectedSR("");
        setCustomTcNumber("");
        setLeavingClass("");
        setPromotedTo("");
        setFeeDuesStatus("NIL (All Dues Cleared)");
        setTcRemarks("");
        setFeeSummary(null);
        setAllowFeeOverride(false);
        setIssueStatus(null);
        setBanner({
          ok: true,
          msg: res.staged
            ? res.message || "TC request submitted to Director's Approval Desk."
            : res.message || `TC ${res.tcRecord?.tcNumber} issued successfully.`,
        });
        router.refresh();
      } else {
        setIssueStatus({ ok: false, msg: res.error || "Failed to issue TC." });
      }
    });
  };

  // ── Handle Update Receiver ─────────────────────────────────────────
  const openReceiverModal = (record: TCRegisterRecordDTO) => {
    setReceiverModal(record);
    setReceivedByName(record.receivedByName || "");
    setReceivedByRelation(record.receivedByRelation || "Father");
    setReceivedDate(
      record.receivedDate
        ? new Date(record.receivedDate).toISOString().split("T")[0]
        : new Date().toISOString().split("T")[0]
    );
    setReceiverStatus(null);
  };

  const handleUpdateReceiver = () => {
    if (!receiverModal || !receivedByName.trim()) {
      setReceiverStatus({ ok: false, msg: "Receiver name is required." });
      return;
    }
    setReceiverStatus(null);
    startReceiverTransition(async () => {
      const res = await updateTCReceiverDetails({
        tcId: receiverModal.id,
        receivedByName: receivedByName.trim(),
        receivedByRelation,
        receivedDate,
        receiptSignatureStatus: "SIGNED",
      });
      if (res.success) {
        setReceiverModal(null);
        setBanner({
          ok: true,
          msg: `Receiver details saved for ${receiverModal.tcNumber}. Marked as SIGNED.`,
        });
        router.refresh();
      } else {
        setReceiverStatus({ ok: false, msg: res.error || "Failed to update receiver." });
      }
    });
  };

  // ── Handle Scanned Countersigned TC Upload ─────────────────────────
  const handleUploadScannedTC = async (tcId: string, file: File | undefined) => {
    if (!file) return;
    setUploadingTcId(tcId);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await uploadScannedTCDocumentAction(tcId, fd);
      if (res.success) {
        setBanner({ ok: true, msg: res.message || "Scanned TC document uploaded." });
        router.refresh();
      } else {
        setBanner({ ok: false, msg: res.error || "Failed to upload scanned TC." });
      }
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : "Unexpected upload error.",
      });
    } finally {
      setUploadingTcId(null);
    }
  };

  // ── Handle Director TC Cancellation & Re-Admission ─────────────────
  const handleConfirmCancelTC = () => {
    if (!cancelModal || !cancelReason.trim()) {
      setCancelError("A mandatory cancellation reason is required.");
      return;
    }
    setCancelError(null);
    startCancelTransition(async () => {
      const res = await cancelTransferCertificateAction(cancelModal.id, cancelReason.trim());
      if (res.success) {
        setCancelModal(null);
        setCancelReason("");
        setBanner({ ok: true, msg: res.message || "TC cancelled and scholar re-admitted." });
        router.refresh();
      } else {
        setCancelError(res.error || "Failed to cancel TC.");
      }
    });
  };

  // ── Export Filtered TC Register to CSV ─────────────────────────────
  const handleExportCSV = () => {
    const csvCell = (val: string | null | undefined) =>
      `"${String(val ?? "").replace(/"/g, '""')}"`;

    const headers = [
      "TC Number",
      "SR Number",
      "Student Name",
      "Father's Name",
      "Leaving Class",
      "Leaving Date",
      "Years Studied",
      "Promoted To",
      "Fee Dues Status",
      "Conduct",
      "Issued By",
      "TC Status",
      "Collection Status",
      "Received By",
      "Received Date",
      "Trace Code",
    ].join(",");

    const rows = filtered.map((r) =>
      [
        csvCell(r.tcNumber),
        csvCell(r.studentSrNumber),
        csvCell(r.studentName),
        csvCell(r.fatherName),
        csvCell(r.leavingClass),
        csvCell(formatDate(r.leavingDate)),
        csvCell(r.yearsStudied),
        csvCell(r.promotedTo || ""),
        csvCell(r.feeDuesStatus || "NIL"),
        csvCell(r.conduct),
        csvCell(r.issuedBy),
        csvCell(r.status),
        csvCell(r.receiptSignatureStatus),
        csvCell(r.receivedByName ? `${r.receivedByName} (${r.receivedByRelation || ""})` : ""),
        csvCell(r.receivedDate ? formatDate(r.receivedDate) : ""),
        csvCell(r.traceCode),
      ].join(",")
    );

    const blob = new Blob([[headers, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `TownHall_TC_Register_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {/* Global Feedback Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-bold ${
            banner.ok
              ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
              : "bg-red-950/60 text-red-300 border-red-800/70"
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Controls & Filters Bar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by student name, TC number, SR number, father, class…"
              className="w-full bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-xl pl-10 pr-4 py-2.5 text-sm outline-none focus:border-red-500/60 placeholder:text-zinc-600 transition-colors"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filtered.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 transition-colors disabled:opacity-40 cursor-pointer"
              title="Export Filtered TC Register to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV ({filtered.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setIssueStatus(null);
                setFeeSummary(null);
                setAllowFeeOverride(false);
                setSelectedSR("");
                setCustomTcNumber("");
                setLeavingClass("");
                setFeeDuesStatus("NIL (All Dues Cleared)");
                setIssuingModal(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-red-600 hover:bg-red-500 text-white border border-red-500 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Issue TC
            </button>
          </div>
        </div>

        {/* Filter Row: Year, Leaving Class, TC Status, Receiver Status */}
        <div className="flex flex-wrap items-center gap-2 bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-zinc-500 font-bold mr-1">
            <Filter className="w-3.5 h-3.5" />
            Filters:
          </span>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="bg-zinc-950 border border-zinc-700 text-zinc-200 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-red-500/60"
          >
            <option value="ALL">All Years</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Year {y}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="bg-zinc-950 border border-zinc-700 text-zinc-200 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-red-500/60"
          >
            <option value="ALL">All Leaving Classes</option>
            {availableClasses.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={tcStatusFilter}
            onChange={(e) => setTcStatusFilter(e.target.value as "ALL" | "ISSUED" | "CANCELLED")}
            className="bg-zinc-950 border border-zinc-700 text-zinc-200 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-red-500/60"
          >
            <option value="ALL">All TC Statuses</option>
            <option value="ISSUED">Issued (Active)</option>
            <option value="CANCELLED">Cancelled / Revoked</option>
          </select>

          <select
            value={receiverFilter}
            onChange={(e) =>
              setReceiverFilter(e.target.value as "ALL" | "SIGNED" | "PENDING_COLLECTION")
            }
            className="bg-zinc-950 border border-zinc-700 text-zinc-200 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-red-500/60"
          >
            <option value="ALL">All Collection States</option>
            <option value="SIGNED">✓ Signed &amp; Collected</option>
            <option value="PENDING_COLLECTION">⏳ Pending Collection</option>
          </select>

          {(yearFilter !== "ALL" ||
            classFilter !== "ALL" ||
            tcStatusFilter !== "ALL" ||
            receiverFilter !== "ALL" ||
            search) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setYearFilter("ALL");
                setClassFilter("ALL");
                setTcStatusFilter("ALL");
                setReceiverFilter("ALL");
              }}
              className="ml-auto text-[11px] font-bold text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* TC Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 border border-dashed border-zinc-800 rounded-3xl space-y-3">
          <FileText className="w-10 h-10 text-zinc-700 mx-auto" />
          <p className="text-sm font-bold text-zinc-400">No Transfer Certificates Found</p>
          <p className="text-xs text-zinc-600">
            {search || yearFilter !== "ALL" || classFilter !== "ALL" || tcStatusFilter !== "ALL"
              ? "Try adjusting your search or filter selections."
              : "Issue the first TC using the button above."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((record) => {
            const isCancelled = record.status === "CANCELLED";
            return (
              <div
                key={record.id}
                className={`bg-zinc-900/70 border rounded-2xl p-5 hover:border-zinc-600 transition-colors ${
                  isCancelled ? "border-zinc-800/70 opacity-75" : "border-zinc-800"
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        isCancelled
                          ? "bg-zinc-950 border-zinc-800"
                          : "bg-red-950/60 border-red-800/60"
                      }`}
                    >
                      {isCancelled ? (
                        <Ban className="w-5 h-5 text-zinc-500" />
                      ) : (
                        <User className="w-5 h-5 text-red-400" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-bold text-sm uppercase ${
                            isCancelled ? "line-through text-zinc-400" : "text-zinc-100"
                          }`}
                        >
                          {record.studentName}
                        </span>
                        {isCancelled ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-red-950/70 text-red-300 border-red-800/70">
                            REVOKED / CANCELLED
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                              record.receiptSignatureStatus === "SIGNED"
                                ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                                : "bg-amber-950/60 text-amber-400 border-amber-800/60"
                            }`}
                          >
                            {record.receiptSignatureStatus === "SIGNED"
                              ? "✓ Signed & Collected"
                              : "⏳ Pending Collection"}
                          </span>
                        )}
                        {record.feeDuesStatus &&
                          record.feeDuesStatus.toUpperCase().includes("PENDING") && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border bg-amber-950/60 text-amber-300 border-amber-800/60">
                              Fees: {record.feeDuesStatus}
                            </span>
                          )}
                      </div>

                      <p className="text-xs text-zinc-500">
                        S.R.: <span className="font-mono text-zinc-300">{record.studentSrNumber}</span>
                        {" · "}Father: <span className="text-zinc-300">{record.fatherName}</span>
                      </p>

                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-zinc-400 pt-0.5">
                        <span>
                          <span className="text-zinc-600">TC No:</span>{" "}
                          <span className="font-mono font-bold text-red-300">{record.tcNumber}</span>
                        </span>
                        <span>
                          <span className="text-zinc-600">Left Class:</span> {record.leavingClass}
                        </span>
                        <span>
                          <span className="text-zinc-600">Leaving Date:</span>{" "}
                          {formatDate(record.leavingDate)}
                        </span>
                        <span>
                          <span className="text-zinc-600">Years:</span> {record.yearsStudied}
                        </span>
                        <span>
                          <span className="text-zinc-600">Conduct:</span> {record.conduct}
                        </span>
                        <span>
                          <span className="text-zinc-600">Issued By:</span> {record.issuedBy}
                        </span>
                      </div>

                      {record.receivedByName && !isCancelled && (
                        <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 mt-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Collected by <strong>{record.receivedByName}</strong> (
                          {record.receivedByRelation}) on {formatDate(record.receivedDate)}
                        </div>
                      )}

                      {isCancelled && record.cancelReason && (
                        <div className="text-[11px] text-rose-300 mt-1 bg-rose-950/40 px-2.5 py-1 rounded-lg border border-rose-900/50 inline-block">
                          <strong>Cancelled ({formatDate(record.cancelledAt)}):</strong>{" "}
                          {record.cancelReason}
                        </div>
                      )}

                      {record.remarks && (
                        <p className="text-[11px] text-zinc-500 mt-1 italic">
                          &quot;{record.remarks}&quot;
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <Link
                      href={`/students/${encodeURIComponent(record.studentSrNumber)}`}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 transition-colors"
                      title="View Scholar Profile"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                      <span>Profile</span>
                    </Link>
                    <Link
                      href={`/students/${encodeURIComponent(record.studentSrNumber)}/transfer-certificate`}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-red-950/60 hover:bg-red-900/60 text-red-300 border border-red-800/60 transition-colors"
                      title="View & Print Official TC"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Print TC</span>
                    </Link>
                    <Link
                      href={`/students/${encodeURIComponent(record.studentSrNumber)}/sr-front-page`}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-800/60 transition-colors"
                      title="View SR Master Folio"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>SR</span>
                    </Link>

                    {/* Scanned Countersigned TC Controls */}
                    {record.scannedDocPath ? (
                      <>
                        <a
                          href={getEnclosureUrl(record.scannedDocPath)}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-800/60 transition-colors"
                          title="View Scanned Countersigned TC"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Scan</span>
                        </a>
                        <a
                          href={getEnclosureUrl(record.scannedDocPath, { download: true })}
                          className="flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg bg-zinc-900 hover:bg-zinc-800 text-cyan-300 border border-zinc-700 transition-colors"
                          title="Download Scanned TC"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </>
                    ) : null}

                    {!isCancelled && (
                      <label
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700 transition-colors cursor-pointer"
                        title={
                          record.scannedDocPath
                            ? "Replace Scanned Countersigned TC"
                            : "Upload Scanned Countersigned TC (PDF/Image)"
                        }
                      >
                        {uploadingTcId === record.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>{record.scannedDocPath ? "Re-Upload" : "Upload Scan"}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          disabled={uploadingTcId === record.id}
                          onChange={(e) => {
                            void handleUploadScannedTC(record.id, e.target.files?.[0]);
                            e.target.value = "";
                          }}
                          className="hidden"
                        />
                      </label>
                    )}

                    {/* Receiver Collection Button (always enabled for PENDING; enabled for Director post-SIGNED to fix typos) */}
                    {!isCancelled &&
                      (record.receiptSignatureStatus !== "SIGNED" || isDirector) && (
                        <button
                          type="button"
                          onClick={() => openReceiverModal(record)}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-400 border border-emerald-800/60 transition-colors cursor-pointer"
                          title={
                            record.receiptSignatureStatus === "SIGNED"
                              ? "Director: Edit Signed Receiver Details"
                              : "Record Physical TC Collection"
                          }
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          <span>
                            {record.receiptSignatureStatus === "SIGNED" ? "Edit Sign" : "Collect"}
                          </span>
                        </button>
                      )}

                    {/* Director Cancel TC & Re-Admit */}
                    {!isCancelled && isDirector && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelModal(record);
                          setCancelReason("");
                          setCancelError(null);
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 border border-rose-800/60 transition-colors cursor-pointer"
                        title="Director Only: Cancel TC & Restore Scholar to Active Status"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}

                    <Link
                      href={`/verify/${encodeURIComponent(record.traceCode)}`}
                      target="_blank"
                      className="flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg bg-zinc-950 hover:bg-zinc-900 text-zinc-400 border border-zinc-800 transition-colors"
                      title={`Verify cryptographic trace code: ${record.traceCode}`}
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── ISSUE TC MODAL ──────────────────────────────────────────────── */}
      {issuingModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-red-950/60 border border-red-800/60 flex items-center justify-center">
                  <FileText className="w-4 h-4 text-red-400" />
                </div>
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">Issue Transfer Certificate</h2>
                  <p className="text-[10px] text-zinc-500">
                    {isDirector
                      ? "Director Executive Issuance • Immediate freeze & official numbering"
                      : "Maker-Checker Submission • Routed to Director's Approval Desk"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIssuingModal(false);
                  setIssueStatus(null);
                }}
                className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[72vh] overflow-y-auto">
              {/* Student select */}
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  Active Eligible Student <span className="text-red-400">*</span>
                </label>
                <select
                  value={selectedSR}
                  onChange={(e) => void handleSelectStudentForTC(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-red-500/60"
                >
                  <option value="">— Select Student —</option>
                  {eligibleStudents.map((s) => (
                    <option
                      key={s.srNumber}
                      value={s.srNumber}
                      disabled={s.hasPendingTCRequest}
                    >
                      {s.fullName} ({s.srNumber}) — {s.currentClass}
                      {s.hasPendingTCRequest ? " [Pending Director Approval]" : ""}
                    </option>
                  ))}
                </select>
                {eligibleStudents.length === 0 && (
                  <p className="text-xs text-amber-400 mt-1">
                    No active eligible students available for TC issuance.
                  </p>
                )}
              </div>

              {/* Live Fees Portal Verification Strip */}
              {selectedSR && (
                <div>
                  {loadingFees ? (
                    <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      Checking live Fees Portal ledger…
                    </div>
                  ) : feeSummary?.hasPendingDues ? (
                    <div className="bg-red-950/50 border border-red-800/80 rounded-xl p-3.5 space-y-2 text-xs">
                      <div className="flex items-start gap-2 text-red-300">
                        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Live Pending Fee Dues Detected</p>
                          <p className="text-[11px] text-red-200/80">
                            Ledger reports <strong>{feeSummary.feeDuesStatusLabel}</strong>.
                            {feeSummary.overdueMonthLabels.length > 0
                              ? ` Overdue: ${feeSummary.overdueMonthLabels.slice(0, 4).join(", ")}.`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <label className="flex items-start gap-2 pt-1 cursor-pointer text-red-100">
                        <input
                          type="checkbox"
                          checked={allowFeeOverride}
                          onChange={(e) => setAllowFeeOverride(e.target.checked)}
                          className="mt-0.5 rounded bg-zinc-900 border-red-500 text-red-500"
                        />
                        <span className="text-[11px] font-bold">
                          {isDirector
                            ? "Director Override: Authorize issuing TC with unpaid balance recorded."
                            : "Acknowledge pending balance for Director review & override."}
                        </span>
                      </label>
                    </div>
                  ) : feeSummary ? (
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 rounded-xl px-3.5 py-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>
                        Live Fees Portal Verified: NIL Pending Dues
                        {!feeSummary.hasFeeProfile ? " (No fee profile configured)" : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Custom TC Number (Optional)
                  </label>
                  <input
                    value={customTcNumber}
                    onChange={(e) => setCustomTcNumber(e.target.value)}
                    placeholder="Auto-assigned on approval"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60 font-mono placeholder:font-sans placeholder:text-zinc-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Leaving Date <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="date"
                    value={leavingDate}
                    onChange={(e) => setLeavingDate(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Leaving Class <span className="text-red-400">*</span>
                  </label>
                  <input
                    value={leavingClass}
                    onChange={(e) => setLeavingClass(e.target.value)}
                    placeholder="e.g. Class 9"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">Promoted To</label>
                  <input
                    value={promotedTo}
                    onChange={(e) => setPromotedTo(e.target.value)}
                    placeholder="e.g. Promoted to Class 10"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60 placeholder:text-zinc-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Fee Dues Status (Auto-Synced)
                  </label>
                  <input
                    value={feeDuesStatus}
                    onChange={(e) => setFeeDuesStatus(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">Conduct</label>
                  <select
                    value={conduct}
                    onChange={(e) => setConduct(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  >
                    {CONDUCT_OPTIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Reason for Leaving
                  </label>
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  >
                    {REASON_OPTIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">Issued By</label>
                  <input
                    value={issuedBy}
                    onChange={(e) => setIssuedBy(e.target.value)}
                    placeholder="Principal"
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-red-500/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  TC Remarks (optional)
                </label>
                <textarea
                  value={tcRemarks}
                  onChange={(e) => setTcRemarks(e.target.value)}
                  rows={2}
                  placeholder="Any special notes for this TC…"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-red-500/60 resize-none placeholder:text-zinc-600"
                />
              </div>

              {issueStatus && (
                <div
                  className={`flex items-center gap-2 text-xs font-bold px-3 py-2.5 rounded-xl border ${
                    issueStatus.ok
                      ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                      : "bg-red-950/60 text-red-400 border-red-800/60"
                  }`}
                >
                  {issueStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  {issueStatus.msg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setIssuingModal(false)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleIssueTC}
                disabled={
                  isPending ||
                  !selectedSR ||
                  loadingFees ||
                  (Boolean(feeSummary?.hasPendingDues) && !allowFeeOverride)
                }
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-xl border border-red-500 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {isPending ? "Submitting…" : isDirector ? "Issue Official TC" : "Submit TC Request"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── RECEIVER / SIGN MODAL ───────────────────────────────────────── */}
      {receiverModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center">
                  <PenLine className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">
                    {receiverModal.receiptSignatureStatus === "SIGNED"
                      ? "Edit Signed Receiver Details (Director)"
                      : "Sign & Collect TC"}
                  </h2>
                  <p className="text-[10px] text-zinc-500">
                    {receiverModal.tcNumber} — {receiverModal.studentName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiverModal(null)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                  Received By (Full Name) <span className="text-red-400">*</span>
                </label>
                <input
                  value={receivedByName}
                  onChange={(e) => setReceivedByName(e.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Relation to Student
                  </label>
                  <select
                    value={receivedByRelation}
                    onChange={(e) => setReceivedByRelation(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  >
                    {RELATION_OPTIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-400 mb-1.5">
                    Date of Collection
                  </label>
                  <input
                    type="date"
                    value={receivedDate}
                    onChange={(e) => setReceivedDate(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {receiverStatus && (
                <div
                  className={`flex items-center gap-2 text-xs font-bold px-3 py-2.5 rounded-xl border ${
                    receiverStatus.ok
                      ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/60"
                      : "bg-red-950/60 text-red-400 border-red-800/60"
                  }`}
                >
                  {receiverStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  {receiverStatus.msg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setReceiverModal(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpdateReceiver}
                disabled={isReceiverPending}
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-600 rounded-xl border border-emerald-600 disabled:opacity-50 cursor-pointer"
              >
                {isReceiverPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {isReceiverPending ? "Saving…" : "Save Receiver Details"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DIRECTOR CANCEL TC & RE-ADMIT MODAL ─────────────────────────── */}
      {cancelModal && isDirector && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-rose-800/70 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5 text-rose-400">
                <Ban className="w-5 h-5" />
                <div>
                  <h2 className="font-bold text-zinc-100 text-sm">Cancel TC &amp; Re-Admit Scholar</h2>
                  <p className="text-[10px] font-mono text-zinc-500">
                    {cancelModal.tcNumber} — {cancelModal.studentName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelModal(null)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-zinc-300 leading-relaxed">
                This Director-only action marks <strong>{cancelModal.tcNumber}</strong> as{" "}
                <strong className="text-rose-400">CANCELLED / REVOKED</strong> on public verification
                and unfreezes <strong>{cancelModal.studentName}</strong> ({cancelModal.studentSrNumber})
                back to Active (APPROVED) status across Directory, Marks, and Fees.
              </p>
              <div>
                <label className="block font-bold text-zinc-400 mb-1.5">
                  Mandatory Cancellation Reason <span className="text-red-400">*</span>
                </label>
                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={3}
                  placeholder="e.g. Issued by mistake / Parent opted to continue enrollment…"
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-100 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-rose-500/60 resize-none"
                />
              </div>
              {cancelError && (
                <div className="flex items-center gap-2 font-bold px-3 py-2.5 rounded-xl border bg-red-950/60 text-red-400 border-red-800/60">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {cancelError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-900/80">
              <button
                type="button"
                onClick={() => setCancelModal(null)}
                className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-zinc-200 rounded-xl border border-zinc-700 bg-zinc-900 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={isCancelPending}
                onClick={handleConfirmCancelTC}
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {isCancelPending && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm Cancellation &amp; Re-Admit
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
