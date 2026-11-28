"use client";

import React, { useRef, useState, useTransition } from "react";
import { useReactToPrint } from "react-to-print";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Printer,
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  BookOpen,
  Home,
  ShieldCheck,
  Award,
  Edit3,
  CheckCircle2,
  Lock,
  ChevronDown,
  ChevronUp,
  Sparkles,
  X,
  AlertCircle,
  Loader2,
  AlertTriangle,
  Upload,
  Eye,
  Download,
  Ban,
} from "lucide-react";
import {
  TransferCertificate,
  type TransferCertificateData,
  TC_BASE_CLASSES,
} from "./TransferCertificate";
import { recordAuditLogAction } from "@/actions/audit";
import {
  issueTransferCertificate,
  uploadScannedTCDocumentAction,
  cancelTransferCertificateAction,
} from "@/actions/tcActions";
import type { StudentPendingFeeSummary } from "@/actions/feeActions";
import { getEnclosureUrl } from "@/lib/enclosures";

interface TransferCertificateClientProps {
  student: TransferCertificateData;
  isTcIssued?: boolean;
  isDirector?: boolean;
  pendingFeeSummary?: StudentPendingFeeSummary;
  tcRecord?: {
    id: string;
    tcNumber: string;
    leavingClass: string;
    leavingDate: string;
    reasonForLeaving?: string | null;
    conduct?: string;
    promotedTo?: string | null;
    feeDuesStatus?: string | null;
    remarks?: string | null;
    issuedBy?: string;
    status: string;
    receiptSignatureStatus: string;
    scannedDocPath?: string | null;
    traceCode: string;
  } | null;
  lastStudiedClass?: string;
}

export function TransferCertificateClient({
  student: initialStudent,
  isTcIssued = false,
  isDirector = false,
  pendingFeeSummary,
  tcRecord = null,
  lastStudiedClass = "Class 1",
}: TransferCertificateClientProps) {
  const router = useRouter();
  const [data, setData] = useState<TransferCertificateData>(initialStudent);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [isEditing, setIsEditing] = useState(false);
  const [, startAuditTransition] = useTransition();

  // Official TC Issuance modal state — leave TC Number blank for automatic atomic assignment
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueTcNumber, setIssueTcNumber] = useState("");
  const [issueLeavingDate, setIssueLeavingDate] = useState(new Date().toISOString().split("T")[0]);
  const [issueLeavingClass, setIssueLeavingClass] = useState(lastStudiedClass || "Class 1");
  const [issuePromotedTo, setIssuePromotedTo] = useState("");
  const [issueFeeDuesStatus, setIssueFeeDuesStatus] = useState(
    pendingFeeSummary?.hasPendingDues
      ? pendingFeeSummary.feeDuesStatusLabel
      : "NIL (All Dues Cleared)"
  );
  const [issueConduct, setIssueConduct] = useState("Good");
  const [issueReason, setIssueReason] = useState("Passed Higher Secondary / Matriculation");
  const [issueIssuedBy, setIssueIssuedBy] = useState("Principal");
  const [issueRemarks, setIssueRemarks] = useState("");
  const [allowFeeOverride, setAllowFeeOverride] = useState(false);
  const [issueResultMsg, setIssueResultMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isIssuing, startIssuing] = useTransition();

  // Scanned TC upload state
  const [uploadMsg, setUploadMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Director TC cancellation modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelMsg, setCancelMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isCancelling, startCancelling] = useTransition();

  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `TC_${data.admissionNo.replace(/[^a-zA-Z0-9_-]/g, "_")}_${data.studentName.replace(/\s+/g, "_")}`,
    pageStyle: `
      @page {
        size: A4 portrait;
        margin: 6mm 4mm;
      }
      @media print {
        html, body {
          width: 210mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .no-print {
          display: none !important;
        }
        .transfer-certificate-root {
          box-shadow: none !important;
          margin: 0 auto !important;
          width: 100% !important;
          min-height: 100% !important;
          padding: 0 !important;
        }
      }
    `,
    onAfterPrint: () => {
      startAuditTransition(async () => {
        await recordAuditLogAction({
          actionType: "PRINT_TC",
          studentSrNumber: data.admissionNo,
          prefix: "TCPRT",
          details: {
            serialNo: data.serialNo,
            tcTraceCode: data.traceCode,
            studentName: data.studentName,
            printedAt: new Date().toISOString(),
          },
        });
      });
    },
  });

  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 10, 150));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 10, 60));
  const handleZoomReset = () => setZoomLevel(100);

  // Draft-only academic row tweak (locked once official TC is issued)
  const handleAcademicRowChange = (
    className: string,
    field: "dateOfAdmission" | "result" | "workAndConduct",
    value: string
  ) => {
    if (isTcIssued) return;
    setData((prev) => {
      const history = { ...(prev.academicHistory || {}) };
      const row = { ...(history[className] || { className }) };
      row[field] = value;
      history[className] = row;
      const rows = (prev.academicRows || []).map((r) =>
        r.className === className ? { ...r, [field]: value } : r
      );
      return {
        ...prev,
        academicHistory: history,
        academicRows: rows.length > 0 ? rows : prev.academicRows,
      };
    });
  };

  const handleIssueOfficialTC = () => {
    if (!issueLeavingClass.trim() || !issueLeavingDate) {
      setIssueResultMsg({ ok: false, msg: "Leaving class and date of leaving are required." });
      return;
    }
    if (pendingFeeSummary?.hasPendingDues && !allowFeeOverride) {
      setIssueResultMsg({
        ok: false,
        msg: "Pending fees detected. Please confirm the fee dues override checkbox to proceed.",
      });
      return;
    }

    setIssueResultMsg(null);
    startIssuing(async () => {
      const res = await issueTransferCertificate({
        studentSrNumber: data.admissionNo,
        leavingClass: issueLeavingClass.trim(),
        leavingDate: issueLeavingDate,
        tcNumber: issueTcNumber.trim() || undefined,
        promotedTo: issuePromotedTo.trim() || undefined,
        feeDuesStatus: issueFeeDuesStatus.trim() || "NIL (All Dues Cleared)",
        issuedBy: issueIssuedBy.trim() || "Principal",
        reasonForLeaving: issueReason,
        conduct: issueConduct,
        remarks: issueRemarks.trim() || undefined,
        allowPendingFeesOverride: allowFeeOverride,
      });

      if (res.success) {
        setIssueResultMsg({
          ok: true,
          msg: res.message || "Transfer Certificate successfully processed.",
        });
        router.refresh();
        if (!res.staged) {
          setTimeout(() => {
            setIssueModalOpen(false);
            router.refresh();
          }, 1200);
        }
      } else {
        setIssueResultMsg({
          ok: false,
          msg: res.error || "Failed to issue Transfer Certificate.",
        });
      }
    });
  };

  const handleUploadScannedTC = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !tcRecord) return;

    setIsUploading(true);
    setUploadMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await uploadScannedTCDocumentAction(tcRecord.id, fd);
      if (res.success) {
        setUploadMsg({ ok: true, msg: res.message || "Scanned TC uploaded." });
        router.refresh();
      } else {
        setUploadMsg({ ok: false, msg: res.error || "Failed to upload scanned TC." });
      }
    } catch (err) {
      setUploadMsg({
        ok: false,
        msg: err instanceof Error ? err.message : "Upload failed.",
      });
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const handleCancelTC = () => {
    if (!tcRecord || !cancelReason.trim()) {
      setCancelMsg({ ok: false, msg: "Please enter a mandatory cancellation reason." });
      return;
    }
    setCancelMsg(null);
    startCancelling(async () => {
      const res = await cancelTransferCertificateAction(tcRecord.id, cancelReason.trim());
      if (res.success) {
        setCancelModalOpen(false);
        setCancelReason("");
        router.refresh();
      } else {
        setCancelMsg({ ok: false, msg: res.error || "Failed to cancel TC." });
      }
    });
  };

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col font-sans text-stone-900 pb-16">
      {/* Live Fee Dues Warning Strip (when viewing un-issued draft) */}
      {!isTcIssued && pendingFeeSummary?.hasPendingDues && (
        <div className="bg-amber-950 text-amber-100 border-b border-amber-800 px-4 py-2.5 text-xs flex flex-col sm:flex-row items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Live Fees Portal Alert:</strong> Scholar has pending dues of{" "}
              <strong className="font-mono text-amber-300">
                {pendingFeeSummary.feeDuesStatusLabel}
              </strong>
              . Clear dues before issuing TC or confirm Director override.
            </span>
          </div>
          <Link
            href="/fees"
            className="font-bold text-amber-200 hover:text-white underline shrink-0"
          >
            Open Fees Portal &rarr;
          </Link>
        </div>
      )}

      {/* TC Record Freeze Alert Banner */}
      {isTcIssued && tcRecord && (
        <div className="bg-red-950 text-red-200 border-b border-red-800 px-4 py-2.5 text-xs flex flex-col md:flex-row items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-red-400 shrink-0" />
            <span className="font-bold text-white uppercase tracking-wide">
              Official TC Issued — Academic Record Locked
            </span>
            <span className="font-mono text-red-300 font-bold">({tcRecord.tcNumber})</span>
            <Link
              href={`/verify/${encodeURIComponent(tcRecord.traceCode)}`}
              target="_blank"
              className="font-mono text-[11px] bg-red-900/70 hover:bg-red-800 text-red-100 px-2 py-0.5 rounded border border-red-700"
            >
              Verify: {tcRecord.traceCode}
            </Link>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {tcRecord.scannedDocPath ? (
              <>
                <a
                  href={getEnclosureUrl(tcRecord.scannedDocPath)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-900/70 hover:bg-emerald-800 text-emerald-100 font-bold border border-emerald-700"
                >
                  <Eye className="w-3.5 h-3.5" />
                  View Signed Scan
                </a>
                <a
                  href={getEnclosureUrl(tcRecord.scannedDocPath, { download: true })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900/80 hover:bg-stone-800 text-stone-100 font-bold border border-stone-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
              </>
            ) : null}

            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-900/80 hover:bg-red-800 text-white font-bold border border-red-700 cursor-pointer">
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{tcRecord.scannedDocPath ? "Replace Scan" : "Upload Signed Scan"}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={isUploading}
                onChange={handleUploadScannedTC}
                className="hidden"
              />
            </label>

            {isDirector && (
              <button
                type="button"
                onClick={() => {
                  setCancelReason("");
                  setCancelMsg(null);
                  setCancelModalOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-black transition-colors cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                Cancel TC &amp; Re-Admit
              </button>
            )}

            <Link
              href="/tc-register"
              className="inline-flex items-center gap-1 font-bold text-red-100 hover:text-white underline shrink-0"
            >
              <span>TC Register &rarr;</span>
            </Link>
          </div>
        </div>
      )}

      {uploadMsg && (
        <div
          className={`px-4 py-2 text-xs font-bold text-center no-print ${
            uploadMsg.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"
          }`}
        >
          {uploadMsg.msg}
        </div>
      )}

      {/* Top Application Header Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-stone-200 shadow-xs no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold text-stone-700 bg-stone-100 hover:bg-stone-200 transition-colors shrink-0"
              title="Return to Home Dashboard"
            >
              <Home className="w-4 h-4 text-stone-700" />
              <span className="hidden sm:inline">Home</span>
            </Link>
            <Link
              href={`/students/${encodeURIComponent(data.admissionNo)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-stone-600 bg-stone-100 hover:bg-stone-200 transition-colors shrink-0"
              title="Return to Student Profile"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Profile</span>
            </Link>

            <div className="h-5 w-px bg-stone-200 hidden sm:block" />

            <div className="truncate">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                  Transfer Certificate
                </span>
                <span className="font-mono text-xs font-bold text-stone-600">
                  {tcRecord?.tcNumber || data.admissionNo}
                </span>
              </div>
              <h1 className="text-sm font-black text-stone-900 truncate">
                {data.studentName} ({data.admissionNo})
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href={`/students/${encodeURIComponent(data.admissionNo)}/sr-front-page`}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              <span>S.R. Folio</span>
            </Link>

            {/* Lock Live Tweak Drawer when official TC is already issued (prevents paper vs DB drift) */}
            {isTcIssued ? (
              <span
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-stone-100 text-stone-500 border border-stone-200"
                title="Issued TCs are locked to database records so printed paper matches /verify"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Verified Snapshot Locked</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditing(!isEditing)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  isEditing
                    ? "bg-amber-900 text-amber-100 border-amber-800"
                    : "bg-stone-100 hover:bg-stone-200 text-stone-700 border-stone-300"
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{isEditing ? "Close Draft Editor" : "Preview Draft Fields"}</span>
                {isEditing ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            {/* Zoom Controls */}
            <div className="hidden lg:flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200 text-xs">
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1.5 hover:bg-white rounded-lg text-stone-600 hover:text-stone-900 transition-colors cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono font-bold text-stone-700 min-w-[45px] text-center">
                {zoomLevel}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1.5 hover:bg-white rounded-lg text-stone-600 hover:text-stone-900 transition-colors cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                className="p-1.5 hover:bg-white rounded-lg text-stone-500 hover:text-stone-800 transition-colors ml-1 border-l border-stone-200 cursor-pointer"
                title="Reset Zoom (100%)"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => handlePrint()}
              className="flex items-center gap-2 bg-[#0f2e60] hover:bg-[#153a77] active:bg-[#0a2044] text-white px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all active:scale-95 cursor-pointer border border-blue-900"
            >
              <Printer className="w-4 h-4" />
              <span>Print TC</span>
            </button>

            {isTcIssued ? (
              <Link
                href="/tc-register"
                className="flex items-center gap-1.5 bg-red-950/80 hover:bg-red-900 text-red-200 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold border border-red-700 transition-colors shadow-xs"
              >
                <Lock className="w-4 h-4 text-red-400" />
                <span>TC Archive</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIssueResultMsg(null);
                  setIssueModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-red-700 hover:bg-red-600 active:bg-red-800 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all cursor-pointer border border-red-800"
              >
                <Award className="w-4 h-4" />
                <span>Issue Official TC</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Draft-only Live Customizer Drawer */}
      {isEditing && !isTcIssued && (
        <div className="max-w-5xl w-full mx-auto mt-4 px-4 sm:px-6 no-print animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-sm font-black uppercase text-stone-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  Draft Transfer Certificate Preview Editor
                </h3>
                <p className="text-xs text-stone-500">
                  Preview adjustments before printing a draft. To issue &amp; archive permanently, use &quot;Issue Official TC&quot;.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="text-xs font-bold px-3 py-1.5 bg-stone-100 hover:bg-stone-200 rounded-lg text-stone-700 cursor-pointer"
              >
                Done
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-stone-700 mb-1">PEN No -</label>
                <input
                  type="text"
                  value={data.penNo || ""}
                  onChange={(e) => setData({ ...data, penNo: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">APAAR ID -</label>
                <input
                  type="text"
                  value={data.apparId || ""}
                  onChange={(e) => setData({ ...data, apparId: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Previous T.C. Status</label>
                <select
                  value={String(data.tcSubmitted || "Not Submitted")}
                  onChange={(e) => setData({ ...data, tcSubmitted: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-bold"
                >
                  <option value="Submitted">Submitted</option>
                  <option value="Not Submitted">Not Submitted</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Date of Removal -</label>
                <input
                  type="text"
                  value={data.dateOfRemoval || ""}
                  onChange={(e) => setData({ ...data, dateOfRemoval: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Issue Date -</label>
                <input
                  type="text"
                  value={data.issueDateFormatted || ""}
                  onChange={(e) => setData({ ...data, issueDateFormatted: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Session</label>
                <input
                  type="text"
                  value={data.sessionYear || ""}
                  onChange={(e) => setData({ ...data, sessionYear: e.target.value })}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono font-bold"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-stone-100">
              <h4 className="font-bold text-xs uppercase text-stone-700 mb-2">
                Class History Table (Draft Preview):
              </h4>
              <div className="max-h-48 overflow-y-auto border border-stone-200 rounded-lg">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-stone-100 sticky top-0 font-bold border-b border-stone-200">
                    <tr>
                      <th className="p-2 w-20 text-center">Class</th>
                      <th className="p-2">Date of Admission / Session</th>
                      <th className="p-2">Result</th>
                      <th className="p-2">Work &amp; Conduct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {TC_BASE_CLASSES.map((cls) => {
                      const row = data.academicHistory?.[cls] || { className: cls };
                      return (
                        <tr key={cls} className="hover:bg-stone-50">
                          <td className="p-1.5 font-bold text-center">{cls}</td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={row.dateOfAdmission || ""}
                              onChange={(e) =>
                                handleAcademicRowChange(cls, "dateOfAdmission", e.target.value)
                              }
                              className="w-full px-2 py-1 bg-white border border-stone-200 rounded text-xs"
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={row.result || ""}
                              onChange={(e) =>
                                handleAcademicRowChange(cls, "result", e.target.value)
                              }
                              className="w-full px-2 py-1 bg-white border border-stone-200 rounded text-xs"
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={row.workAndConduct || ""}
                              onChange={(e) =>
                                handleAcademicRowChange(cls, "workAndConduct", e.target.value)
                              }
                              className="w-full px-2 py-1 bg-white border border-stone-200 rounded text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Document Preview Stage */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 flex flex-col items-center">
        <div
          className="transition-transform origin-top duration-150 shadow-2xl rounded-sm border border-stone-300"
          style={{ transform: `scale(${zoomLevel / 100})` }}
        >
          <div ref={printRef}>
            <TransferCertificate data={data} />
          </div>
        </div>
      </main>

      {/* ── ISSUE OFFICIAL TC MODAL ────────────────────────────────────── */}
      {issueModalOpen && !isTcIssued && (
        <div className="fixed inset-0 z-50 bg-stone-950/80 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-stone-300 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-100 text-red-700 flex items-center justify-center border border-red-200">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-black text-stone-900 text-sm uppercase">
                    Issue Official Transfer Certificate
                  </h2>
                  <p className="text-[11px] text-stone-500">
                    Maker-Checker governance • Freezes academic folio upon approval
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIssueModalOpen(false);
                  setIssueResultMsg(null);
                }}
                className="text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[72vh] overflow-y-auto text-xs text-stone-800">
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-1">
                <div className="flex justify-between font-bold text-stone-900">
                  <span>{data.studentName}</span>
                  <span className="font-mono text-stone-600">S.R. {data.admissionNo}</span>
                </div>
                <div className="text-[11px] text-stone-500 flex gap-4">
                  <span>Father: {data.fatherName}</span>
                  <span>DOB: {data.dateOfBirthFormatted}</span>
                </div>
              </div>

              {/* Live Fee Dues Warning + Mandatory Override Checkbox */}
              {pendingFeeSummary?.hasPendingDues ? (
                <div className="bg-red-50 border border-red-300 rounded-xl p-3.5 space-y-2 text-red-900">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Unpaid Fee Dues Detected</p>
                      <p className="text-[11px]">
                        Live Fees Portal Ledger shows{" "}
                        <strong>{pendingFeeSummary.feeDuesStatusLabel}</strong>.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowFeeOverride}
                      onChange={(e) => setAllowFeeOverride(e.target.checked)}
                      className="mt-0.5 rounded border-red-400 text-red-600"
                    />
                    <span className="text-[11px] font-bold">
                      {isDirector
                        ? "Director Override: I explicitly authorize issuing this TC with pending fee dues recorded on the certificate."
                        : "Acknowledge Pending Dues: Flag unpaid balance for Director review & override."}
                    </span>
                  </label>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-emerald-800 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Live Fees Portal Verified: NIL Pending Dues</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">
                    Custom TC Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={issueTcNumber}
                    onChange={(e) => setIssueTcNumber(e.target.value)}
                    placeholder="Leave blank for auto TC/YYYY/NNN"
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl font-mono font-bold text-xs outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">
                    Date of Leaving <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={issueLeavingDate}
                    onChange={(e) => setIssueLeavingDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">
                    Last Class Studied <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={issueLeavingClass}
                    onChange={(e) => setIssueLeavingClass(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs font-bold outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Promoted To</label>
                  <input
                    type="text"
                    value={issuePromotedTo}
                    onChange={(e) => setIssuePromotedTo(e.target.value)}
                    placeholder="e.g. Promoted to Class 3"
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">
                    Fee Dues Status (Auto-Synced)
                  </label>
                  <input
                    type="text"
                    value={issueFeeDuesStatus}
                    onChange={(e) => setIssueFeeDuesStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Conduct</label>
                  <select
                    value={issueConduct}
                    onChange={(e) => setIssueConduct(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs font-bold outline-none focus:border-red-500"
                  >
                    {["Excellent", "Very Good", "Good", "Satisfactory", "Fair"].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Reason for Leaving</label>
                  <select
                    value={issueReason}
                    onChange={(e) => setIssueReason(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500"
                  >
                    <option value="Passed Higher Secondary / Matriculation">
                      Passed Higher Secondary / Matriculation
                    </option>
                    <option value="Parent Transfer">Parent Transfer</option>
                    <option value="Admission in Another School">Admission in Another School</option>
                    <option value="Migration to Another City">Migration to Another City</option>
                    <option value="Family Reason">Family Reason</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Issued By</label>
                  <input
                    type="text"
                    value={issueIssuedBy}
                    onChange={(e) => setIssueIssuedBy(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">TC Remarks (Optional)</label>
                <textarea
                  value={issueRemarks}
                  onChange={(e) => setIssueRemarks(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500 resize-none"
                />
              </div>

              {issueResultMsg && (
                <div
                  className={`flex items-center gap-2 p-3 rounded-xl border text-xs font-bold ${
                    issueResultMsg.ok
                      ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                      : "bg-red-50 text-red-800 border-red-300"
                  }`}
                >
                  {issueResultMsg.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span>{issueResultMsg.msg}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-6 py-4 border-t border-stone-200 bg-stone-50">
              <span className="text-[10px] text-stone-500">
                {isDirector
                  ? "Director Session Active • Immediate issuance"
                  : "Staff Submission • Routed to Director Approval Desk"}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIssueModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-stone-600 hover:text-stone-900 bg-white border border-stone-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleIssueOfficialTC}
                  disabled={
                    isIssuing || (Boolean(pendingFeeSummary?.hasPendingDues) && !allowFeeOverride)
                  }
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-600 rounded-xl shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isIssuing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Award className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isIssuing
                      ? "Processing..."
                      : isDirector
                      ? "Confirm & Issue TC"
                      : "Submit TC Request"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── DIRECTOR CANCEL TC & RE-ADMIT MODAL ────────────────────────── */}
      {cancelModalOpen && isDirector && tcRecord && (
        <div className="fixed inset-0 z-50 bg-stone-950/80 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-red-300 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-red-50">
              <div className="flex items-center gap-2 text-red-800">
                <Ban className="w-5 h-5" />
                <div>
                  <h2 className="font-black text-sm uppercase">Cancel TC &amp; Re-Admit Scholar</h2>
                  <p className="text-[11px] font-mono text-red-600">{tcRecord.tcNumber}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="text-stone-500 hover:text-stone-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs text-stone-700">
              <p>
                Cancelling this TC will mark <strong>{tcRecord.tcNumber}</strong> as{" "}
                <strong>CANCELLED / REVOKED</strong> on public verification and restore{" "}
                <strong>{data.studentName}</strong> to Active (APPROVED) status across Directory,
                Marks, and Fees.
              </p>
              <div>
                <label className="block font-bold text-stone-800 mb-1">
                  Mandatory Cancellation Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={3}
                  placeholder="e.g. Issued by mistake / Parent decided to continue enrollment…"
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs outline-none focus:border-red-500 resize-none"
                />
              </div>
              {cancelMsg && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-700 font-bold">
                  {cancelMsg.msg}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-stone-200 bg-stone-50">
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-stone-600 bg-white border border-stone-300 rounded-xl cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleCancelTC}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-600 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {isCancelling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm Cancellation &amp; Re-Admit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
