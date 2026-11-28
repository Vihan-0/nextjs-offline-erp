"use client";

import React, { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Users,
  IndianRupee,
  Loader2,
  ShieldCheck,
  Award,
  RotateCcw,
  RefreshCw,
  FileSpreadsheet,
  Home,
} from "lucide-react";
import {
  MASTER_CLASS_HIERARCHY,
  getAvailableSessionYears,
  getNextSessionYear,
} from "@/lib/classHierarchy";
import {
  getPromotionBatchDataAction,
  executeClassPromotionAction,
  type PromotionBatchDataResult,
  type PromotionDecision,
} from "@/actions/promotionActions";

interface PromotionsConsoleClientProps {
  activeSessionYear: string;
  initialBatch: PromotionBatchDataResult;
}

export function PromotionsConsoleClient({
  activeSessionYear,
  initialBatch,
}: PromotionsConsoleClientProps) {
  const router = useRouter();
  const [sourceSessionYear, setSourceSessionYear] = useState(initialBatch.sourceSessionYear);
  const [sourceClass, setSourceClass] = useState(initialBatch.sourceClass);
  const [targetSessionYear, setTargetSessionYear] = useState(
    getNextSessionYear(initialBatch.sourceSessionYear)
  );
  const [carryForwardFeeArrears, setCarryForwardFeeArrears] = useState(true);

  const [batch, setBatch] = useState<PromotionBatchDataResult>(initialBatch);
  const [decisions, setDecisions] = useState<Record<string, PromotionDecision>>(() => {
    const init: Record<string, PromotionDecision> = {};
    initialBatch.candidates.forEach((c) => {
      init[c.srNumber] = c.recommendedDecision;
    });
    return init;
  });

  const [isLoadingCohort, startLoadingCohort] = useTransition();
  const [isExecuting, setIsExecuting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "staged" | "error";
    message: string;
  } | null>(null);

  const sessionOptions = useMemo(
    () => getAvailableSessionYears(activeSessionYear),
    [activeSessionYear]
  );

  const loadCohort = (nextSourceYear: string, nextSourceClass: string) => {
    setFeedback(null);
    startLoadingCohort(async () => {
      const res = await getPromotionBatchDataAction(nextSourceYear, nextSourceClass);
      setBatch(res);
      const nextMap: Record<string, PromotionDecision> = {};
      res.candidates.forEach((c) => {
        nextMap[c.srNumber] = c.recommendedDecision;
      });
      setDecisions(nextMap);
    });
  };

  const handleSourceSessionChange = (val: string) => {
    setSourceSessionYear(val);
    setTargetSessionYear(getNextSessionYear(val));
    loadCohort(val, sourceClass);
  };

  const handleSourceClassChange = (val: string) => {
    setSourceClass(val);
    loadCohort(sourceSessionYear, val);
  };

  const applyBulkDecision = (mode: "RECOMMENDED" | "ALL_PROMOTE" | "ALL_PASS_OUT" | "ALL_SKIP") => {
    const nextMap: Record<string, PromotionDecision> = {};
    batch.candidates.forEach((c) => {
      if (mode === "RECOMMENDED") nextMap[c.srNumber] = c.recommendedDecision;
      else if (mode === "ALL_PROMOTE") nextMap[c.srNumber] = batch.nextClass ? "PROMOTED" : "PASSED_OUT";
      else if (mode === "ALL_PASS_OUT") nextMap[c.srNumber] = "PASSED_OUT";
      else nextMap[c.srNumber] = "SKIP";
    });
    setDecisions(nextMap);
  };

  const summaryCounts = useMemo(() => {
    let promoted = 0;
    let detained = 0;
    let passedOut = 0;
    let skipped = 0;
    let totalPendingArrears = 0;
    let recommendedPromote = 0;
    let recommendedDetain = 0;

    batch.candidates.forEach((c) => {
      const dec = decisions[c.srNumber] || "SKIP";
      if (dec === "PROMOTED") promoted++;
      else if (dec === "DETAINED") detained++;
      else if (dec === "PASSED_OUT") passedOut++;
      else skipped++;

      if (c.recommendedDecision === "PROMOTED" || c.recommendedDecision === "PASSED_OUT") {
        recommendedPromote++;
      } else if (c.recommendedDecision === "DETAINED") {
        recommendedDetain++;
      }
      totalPendingArrears += c.pendingFeeBalance;
    });

    return {
      total: batch.candidates.length,
      promoted,
      detained,
      passedOut,
      skipped,
      actionable: promoted + detained + passedOut,
      recommendedPromote,
      recommendedDetain,
      totalPendingArrears: Math.round(totalPendingArrears * 100) / 100,
    };
  }, [batch.candidates, decisions]);

  const handleConfirmExecute = async () => {
    setIsExecuting(true);
    setFeedback(null);

    try {
      const res = await executeClassPromotionAction({
        sourceSessionYear,
        sourceClass,
        targetSessionYear,
        carryForwardFeeArrears,
        decisions: batch.candidates.map((c) => ({
          srNumber: c.srNumber,
          studentName: c.studentName,
          decision: decisions[c.srNumber] || "SKIP",
          targetClass:
            (decisions[c.srNumber] || "SKIP") === "PROMOTED"
              ? batch.nextClass
              : (decisions[c.srNumber] || "SKIP") === "DETAINED"
              ? sourceClass
              : null,
        })),
      });

      setShowConfirmModal(false);

      if (res.success) {
        setFeedback({
          type: res.staged ? "staged" : "success",
          message: res.message || "Promotion batch processed successfully.",
        });
        loadCohort(sourceSessionYear, sourceClass);
        router.refresh();
      } else {
        setFeedback({
          type: "error",
          message: res.error || "Failed to process promotion batch.",
        });
      }
    } catch (err) {
      setShowConfirmModal(false);
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Unexpected error executing promotions.",
      });
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans pb-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-indigo-950/80 border border-indigo-700/60 text-indigo-300 flex items-center justify-center shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-zinc-100">
                  Year-End Promotion &amp; Detention Console
                </h1>
                <span
                  className={`text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border ${
                    batch.isDirector
                      ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/60"
                      : "bg-amber-950/60 text-amber-300 border-amber-800/60"
                  }`}
                >
                  {batch.isDirector ? "Director Mode (Direct Execution)" : "Staff Mode (Maker-Checker Approval)"}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Promote passing scholars, detain/repeat failing scholars, graduate Class 10/12 cohorts, and roll over unpaid fee arrears cleanly.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800"
            >
              <Home className="w-3.5 h-3.5" />
              Home
            </Link>
            <Link
              href="/registers/data-entry"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              Marks Register
            </Link>
            <Link
              href="/approvals"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-zinc-800"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Approvals Desk
            </Link>
          </div>
        </div>

        {/* Selectors Panel */}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Closing Session (Source)
            </label>
            <select
              value={sourceSessionYear}
              onChange={(e) => handleSourceSessionChange(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-bold text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {sessionOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Source Class
            </label>
            <select
              value={sourceClass}
              onChange={(e) => handleSourceClassChange(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-bold text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {MASTER_CLASS_HIERARCHY.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              New Session (Target)
            </label>
            <select
              value={targetSessionYear}
              onChange={(e) => setTargetSessionYear(e.target.value)}
              className="w-full bg-zinc-950 border border-indigo-700/70 rounded-xl px-3 py-2 text-sm font-bold text-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {sessionOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2">
              <input
                type="checkbox"
                checked={carryForwardFeeArrears}
                onChange={(e) => setCarryForwardFeeArrears(e.target.checked)}
                className="rounded border-zinc-600 text-indigo-500 focus:ring-indigo-500"
              />
              <span>Roll over unpaid fee arrears</span>
            </label>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              feedback.type === "success"
                ? "bg-emerald-950/70 border-emerald-800 text-emerald-200"
                : feedback.type === "staged"
                ? "bg-amber-950/70 border-amber-800 text-amber-200"
                : "bg-red-950/70 border-red-800 text-red-200"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {feedback.type === "error" ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="text-zinc-400 hover:text-white cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Total Eligible</span>
              <Users className="w-4 h-4 text-blue-400" />
            </div>
            <div className="text-2xl font-black font-mono text-zinc-100 mt-1">{summaryCounts.total}</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {sourceClass} → {batch.nextClass || "Graduating"}
            </div>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Recommended Promote</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-black font-mono text-emerald-400 mt-1">
              {summaryCounts.recommendedPromote}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              Selected: {summaryCounts.promoted} Promote · {summaryCounts.passedOut} Pass-Out
            </div>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Recommended Detain</span>
              <XCircle className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-2xl font-black font-mono text-rose-400 mt-1">
              {summaryCounts.recommendedDetain}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              Selected to Repeat {sourceClass}: {summaryCounts.detained}
            </div>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Pending Fee Arrears</span>
              <IndianRupee className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-black font-mono text-amber-300 mt-1">
              ₹{summaryCounts.totalPendingArrears.toLocaleString("en-IN")}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {carryForwardFeeArrears ? "Will carry into target session" : "Carry-forward disabled"}
            </div>
          </div>
        </div>

        {/* Bulk Controls Bar */}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-zinc-400 mr-1">Bulk Select:</span>
            <button
              type="button"
              onClick={() => applyBulkDecision("RECOMMENDED")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-950/70 hover:bg-indigo-900/70 text-indigo-200 border border-indigo-800/70 cursor-pointer"
            >
              Auto-Recommended (&ge;33%)
            </button>
            {batch.nextClass && (
              <button
                type="button"
                onClick={() => applyBulkDecision("ALL_PROMOTE")}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-200 border border-emerald-800/70 cursor-pointer"
              >
                Promote All → {batch.nextClass}
              </button>
            )}
            <button
              type="button"
              onClick={() => applyBulkDecision("ALL_PASS_OUT")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-purple-950/70 hover:bg-purple-900/70 text-purple-200 border border-purple-800/70 cursor-pointer"
            >
              Mark All Passed Out
            </button>
            <button
              type="button"
              onClick={() => applyBulkDecision("ALL_SKIP")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 cursor-pointer"
            >
              Reset / Skip All
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadCohort(sourceSessionYear, sourceClass)}
            disabled={isLoadingCohort}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCohort ? "animate-spin" : ""}`} />
            Refresh Cohort
          </button>
        </div>

        {/* Cohort Table */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-zinc-950/90 border-b border-zinc-800 text-zinc-400 uppercase font-mono text-[10.5px]">
                  <th className="py-3 px-4">S.R. No</th>
                  <th className="py-3 px-4">Scholar &amp; Father</th>
                  <th className="py-3 px-3 text-center">Annual %</th>
                  <th className="py-3 px-3 text-center">Attendance</th>
                  <th className="py-3 px-3 text-right">Pending Fees</th>
                  <th className="py-3 px-3 text-center">Current Status</th>
                  <th className="py-3 px-4 text-right">Decision ({sourceSessionYear} → {targetSessionYear})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {isLoadingCohort ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-zinc-400">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-400" />
                      Loading {sourceClass} ({sourceSessionYear}) scholars...
                    </td>
                  </tr>
                ) : batch.candidates.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-zinc-500">
                      No active (APPROVED) scholars found in <strong>{sourceClass}</strong> for session{" "}
                      <strong>{sourceSessionYear}</strong>.
                    </td>
                  </tr>
                ) : (
                  batch.candidates.map((c) => {
                    const dec = decisions[c.srNumber] || "SKIP";
                    const isBelowPass = c.annualPercentage !== null && c.annualPercentage < 33;
                    return (
                      <tr key={c.srNumber} className="hover:bg-zinc-800/40 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-zinc-200 whitespace-nowrap">
                          <Link
                            href={`/students/${encodeURIComponent(c.srNumber)}`}
                            className="hover:text-indigo-300 underline decoration-zinc-700"
                          >
                            {c.srNumber}
                          </Link>
                          <div className="text-[10px] text-zinc-500">Roll: {c.rollNumber}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-zinc-100 uppercase">{c.studentName}</div>
                          <div className="text-[11px] text-zinc-500">S/D of {c.fatherName}</div>
                        </td>
                        <td className="py-3 px-3 text-center font-mono">
                          {c.annualPercentage !== null ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded font-black ${
                                isBelowPass
                                  ? "bg-rose-950/70 text-rose-300 border border-rose-800/70"
                                  : "bg-emerald-950/70 text-emerald-300 border border-emerald-800/70"
                              }`}
                            >
                              {c.annualPercentage.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-zinc-500">Unassessed</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-zinc-300">
                          {c.attendanceDisplay}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {c.pendingFeeBalance > 0 ? (
                            <span className="font-bold text-amber-300">
                              ₹{c.pendingFeeBalance.toLocaleString("en-IN")}
                            </span>
                          ) : (
                            <span className="text-emerald-400 font-semibold">NIL</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded border ${
                              c.existingResultStatus === "PROMOTED"
                                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/60"
                                : c.existingResultStatus === "DETAINED"
                                ? "bg-rose-950/60 text-rose-300 border-rose-800/60"
                                : "bg-zinc-900 text-zinc-400 border-zinc-700"
                            }`}
                          >
                            {c.existingResultStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                            {batch.nextClass && (
                              <button
                                type="button"
                                onClick={() => setDecisions((p) => ({ ...p, [c.srNumber]: "PROMOTED" }))}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                  dec === "PROMOTED"
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                Promote
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDecisions((p) => ({ ...p, [c.srNumber]: "DETAINED" }))}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                dec === "DETAINED"
                                  ? "bg-rose-600 text-white shadow-xs"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              Detain
                            </button>
                            <button
                              type="button"
                              onClick={() => setDecisions((p) => ({ ...p, [c.srNumber]: "PASSED_OUT" }))}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                dec === "PASSED_OUT"
                                  ? "bg-purple-600 text-white shadow-xs"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              Pass Out
                            </button>
                            <button
                              type="button"
                              onClick={() => setDecisions((p) => ({ ...p, [c.srNumber]: "SKIP" }))}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                dec === "SKIP"
                                  ? "bg-zinc-700 text-zinc-100"
                                  : "text-zinc-500 hover:text-zinc-300"
                              }`}
                            >
                              Skip
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sticky Execution Footer */}
      <footer className="fixed bottom-0 left-0 right-0 bg-zinc-900/95 backdrop-blur-md border-t border-zinc-800 px-6 py-3.5 z-30">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-zinc-300 flex-wrap">
            <span className="font-bold text-emerald-400">{summaryCounts.promoted} Promote</span>
            <span className="text-zinc-600">•</span>
            <span className="font-bold text-rose-400">{summaryCounts.detained} Detain</span>
            <span className="text-zinc-600">•</span>
            <span className="font-bold text-purple-400">{summaryCounts.passedOut} Pass Out</span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-500">{summaryCounts.skipped} Skip</span>
          </div>

          <button
            type="button"
            disabled={summaryCounts.actionable === 0 || isExecuting}
            onClick={() => setShowConfirmModal(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs sm:text-sm shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
            <span>
              {batch.isDirector
                ? `Execute Batch (${summaryCounts.actionable} Scholars)`
                : `Submit Batch for Director Approval (${summaryCounts.actionable})`}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-950 border border-indigo-700 text-indigo-300 flex items-center justify-center">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-zinc-100">
                  Confirm Year-End Promotion Batch
                </h2>
                <p className="text-xs text-zinc-400">
                  {sourceClass} ({sourceSessionYear}) → {targetSessionYear}
                </p>
              </div>
            </div>

            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Promoted to {batch.nextClass || "Next Class"}:</span>
                <span className="font-mono font-black text-emerald-400">{summaryCounts.promoted} scholars</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Detained (Repeat {sourceClass}):</span>
                <span className="font-mono font-black text-rose-400">{summaryCounts.detained} scholars</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Passed Out (Graduated Archive):</span>
                <span className="font-mono font-black text-purple-400">{summaryCounts.passedOut} scholars</span>
              </div>
              <div className="flex justify-between border-t border-zinc-800 pt-2">
                <span className="text-zinc-400">Carry Forward Fee Arrears:</span>
                <span className="font-bold text-amber-300">
                  {carryForwardFeeArrears ? "Yes (Opening Arrears)" : "No"}
                </span>
              </div>
            </div>

            {!batch.isDirector && (
              <div className="bg-amber-950/40 border border-amber-800/60 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  Maker-Checker Governance: Because you are not logged in as Director, this batch will be staged on{" "}
                  <strong>/approvals</strong> for Director execution.
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isExecuting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmExecute}
                disabled={isExecuting}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50"
              >
                {isExecuting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Processing...
                  </>
                ) : batch.isDirector ? (
                  "Confirm & Execute Atomically"
                ) : (
                  "Submit for Director Approval"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
