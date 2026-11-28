"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useReactToPrint } from "react-to-print";
import Link from "next/link";
import {
  Printer,
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  Sliders,
  ChevronDown,
  ChevronUp,
  Home,
  Save,
  Loader2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import {
  LowerPrimaryReportCard,
  type LowerPrimaryReportCardData,
  LOWER_PRIMARY_ACADEMIC_SUBJECTS,
  LOWER_PRIMARY_DEVELOPMENTAL,
  getLowerPrimaryAcademicKey,
} from "./LowerPrimaryReportCard";
import { saveReportCardOverrideAction } from "@/actions/saveAccumulativeMarks";
import {
  getLowerPrimaryDualLabels,
  parseDualValue,
  formatDualValue,
} from "@/lib/dualGrade";

interface LowerPrimaryReportCardClientProps {
  student: LowerPrimaryReportCardData;
}

export function LowerPrimaryReportCardClient({
  student: initialStudent,
}: LowerPrimaryReportCardClientProps) {
  const router = useRouter();
  const [studentData, setStudentData] = useState<LowerPrimaryReportCardData>(initialStudent);
  const [scale, setScale] = useState<number>(0.95);

  const hasMissingGrades = React.useMemo(() => {
    if (!initialStudent.assessments) return true;
    const allKeys: string[] = [];
    LOWER_PRIMARY_ACADEMIC_SUBJECTS.left.forEach((s) =>
      s.components.forEach((c) => allKeys.push(getLowerPrimaryAcademicKey(s.subject, c)))
    );
    LOWER_PRIMARY_ACADEMIC_SUBJECTS.right.forEach((s) =>
      s.components.forEach((c) => allKeys.push(getLowerPrimaryAcademicKey(s.subject, c)))
    );
    return allKeys.some((key) => {
      const g = initialStudent.assessments?.[key];
      return !g || (!g.term1 && !g.term2 && !g.term3 && !g.term4);
    });
  }, [initialStudent]);
  const [isEditorOpen, setIsEditorOpen] = useState(hasMissingGrades);

  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ success: boolean; message: string } | null>(null);

  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Lower_Primary_Report_Card_${studentData.srNumber}_${studentData.studentName.replace(/\s+/g, "_")}`,
    pageStyle: `
      @page {
        size: A4 portrait;
        margin: 4mm 2mm;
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
        .lower-primary-report-card-root {
          box-shadow: none !important;
          margin: 0 auto !important;
          page-break-inside: avoid !important;
          width: 100% !important;
          min-height: 100% !important;
        }
      }
    `,
  });

  const handleGradeChange = (
    key: string,
    term: "term1" | "term2" | "term3" | "term4",
    value: string
  ) => {
    setStudentData((prev) => {
      const current = prev.assessments || {};
      const row = current[key] || {};
      return {
        ...prev,
        assessments: {
          ...current,
          [key]: {
            ...row,
            [term]: value,
          },
        },
      };
    });
  };

  const handleDualGradeChange = (
    key: string,
    term: "term1" | "term2" | "term3" | "term4",
    side: "left" | "right",
    newPartVal: string
  ) => {
    setStudentData((prev) => {
      const current = prev.assessments || {};
      const row = current[key] || {};
      const [existingLeft, existingRight] = parseDualValue(row[term]);
      const nextVal =
        side === "left"
          ? formatDualValue(newPartVal, existingRight)
          : formatDualValue(existingLeft, newPartVal);
      return {
        ...prev,
        assessments: {
          ...current,
          [key]: {
            ...row,
            [term]: nextVal,
          },
        },
      };
    });
  };

  const handleBulkFill = (grade: "A+" | "A" | "B" | "C" | "") => {
    setStudentData((prev) => {
      const updated: Record<string, { term1: string; term2: string; term3: string; term4: string }> = {};

      LOWER_PRIMARY_ACADEMIC_SUBJECTS.left.forEach((subj) => {
        subj.components.forEach((comp) => {
          const isDual = Boolean(getLowerPrimaryDualLabels(comp));
          const val = grade && isDual ? formatDualValue(grade, grade) : grade;
          updated[getLowerPrimaryAcademicKey(subj.subject, comp)] = {
            term1: val,
            term2: val,
            term3: val,
            term4: val,
          };
        });
      });

      LOWER_PRIMARY_ACADEMIC_SUBJECTS.right.forEach((subj) => {
        subj.components.forEach((comp) => {
          const isDual = Boolean(getLowerPrimaryDualLabels(comp));
          const val = grade && isDual ? formatDualValue(grade, grade) : grade;
          updated[getLowerPrimaryAcademicKey(subj.subject, comp)] = {
            term1: val,
            term2: val,
            term3: val,
            term4: val,
          };
        });
      });

      LOWER_PRIMARY_DEVELOPMENTAL.forEach((area) => {
        area.items.forEach((item) => {
          const isDual = Boolean(getLowerPrimaryDualLabels(item));
          const val = grade && isDual ? formatDualValue(grade, grade) : grade;
          updated[item] = {
            term1: val,
            term2: val,
            term3: val,
            term4: val,
          };
        });
      });

      return { ...prev, assessments: updated };
    });
  };

  const handleSaveToDatabase = async () => {
    setIsSaving(true);
    setSaveStatus(null);

    try {
      const result = await saveReportCardOverrideAction({
        srNumber: studentData.srNumber,
        className: studentData.rawClassName || studentData.classAndSection || "Class 1",
        sessionYear: studentData.sessionYear || "2026-2027",
        grades: studentData.assessments,
        attendanceAnnual: studentData.attendance || "",
        teacherRemark: studentData.teacherRemark || "",
        resultStatus: studentData.resultStatus,
        promotedToClass: studentData.promotedToClass ?? studentData.passedAndPromotedToClass ?? "",
      });

      if (result.success) {
        setSaveStatus({
          success: true,
          message: result.message || "Lower primary report card saved to database.",
        });
        router.refresh();
      } else {
        setSaveStatus({
          success: false,
          message: result.error || "Failed to save report card changes.",
        });
      }
    } catch (err) {
      setSaveStatus({
        success: false,
        message: err instanceof Error ? err.message : "An unexpected error occurred.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-900 text-stone-100 flex flex-col font-sans selection:bg-amber-500 selection:text-white">
      <header className="bg-stone-950/90 backdrop-blur-md border-b border-stone-800 sticky top-0 z-40 px-4 py-3 shadow-md no-print">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-300 bg-stone-900 hover:bg-stone-800 transition-colors border border-stone-800"
            >
              <Home className="w-3.5 h-3.5 text-stone-400" />
              <span className="hidden sm:inline">Home</span>
            </Link>
            <Link
              href={`/students/${encodeURIComponent(studentData.srNumber)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-300 bg-stone-900 hover:bg-stone-800 transition-colors border border-stone-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Scholar Profile</span>
            </Link>
            <div className="h-4 w-px bg-stone-800 hidden sm:block" />
            <div>
              <h1 className="text-sm font-black text-stone-100 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
                <span>Lower Primary Report Card (Classes I – II)</span>
              </h1>
              <p className="text-[11px] text-stone-400 font-mono">
                S.R. No: <strong>{studentData.srNumber}</strong> • {studentData.studentName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsEditorOpen(!isEditorOpen)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                isEditorOpen
                  ? "bg-amber-950/60 border-amber-800/60 text-amber-300"
                  : "bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700"
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400" />
              <span>{isEditorOpen ? "Close Editor" : "Tweak Grades"}</span>
              {isEditorOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={handleSaveToDatabase}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 border border-emerald-600"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>Save &amp; Submit</span>
                </>
              )}
            </button>

            <div className="hidden md:flex items-center bg-stone-900 p-0.5 rounded-xl border border-stone-800">
              <button onClick={() => setScale((s) => Math.max(0.6, s - 0.05))} className="p-1.5 text-stone-400 hover:text-stone-100 rounded hover:bg-stone-800 transition-colors cursor-pointer" title="Zoom Out">
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono px-2 text-stone-300 select-none">{Math.round(scale * 100)}%</span>
              <button onClick={() => setScale((s) => Math.min(1.3, s + 0.05))} className="p-1.5 text-stone-400 hover:text-stone-100 rounded hover:bg-stone-800 transition-colors cursor-pointer" title="Zoom In">
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setScale(0.95)} className="p-1.5 text-stone-500 hover:text-stone-300 rounded hover:bg-stone-800 transition-colors border-l border-stone-800 ml-0.5 cursor-pointer" title="Reset Zoom">
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={() => handlePrint()}
              className="inline-flex items-center gap-2 bg-[#0f2e60] hover:bg-[#1a3e7a] text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer border border-blue-800"
            >
              <Printer className="w-4 h-4" />
              <span>Print Report Card</span>
            </button>
          </div>
        </div>
      </header>

      {saveStatus && (
        <div
          className={`max-w-7xl mx-auto w-full mt-4 px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between border no-print ${
            saveStatus.success
              ? "bg-emerald-950/80 text-emerald-200 border-emerald-800"
              : "bg-rose-950/80 text-rose-200 border-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {saveStatus.success ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{saveStatus.message}</span>
          </div>
          <button type="button" onClick={() => setSaveStatus(null)} className="text-stone-400 hover:text-stone-200 font-bold p-1 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {isEditorOpen && (
        <div className="bg-stone-950 border-b border-stone-800 p-5 shadow-xl animate-in slide-in-from-top-2 duration-200 no-print text-stone-100">
          <div className="max-w-7xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-blue-300 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Live Grades &amp; Evaluation Editor (Classes I – II)
                </h3>
                <p className="text-xs text-stone-400">
                  Numeric marks from the Marks Register automatically map to printed Letter Grades (A+, A, B, C). Overrides saved here persist cleanly on reload.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-stone-400">Quick Fill All:</span>
                <button onClick={() => handleBulkFill("A+")} className="px-2.5 py-1 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 text-xs font-bold rounded-lg border border-emerald-800/60 transition-colors cursor-pointer">A+ (Best)</button>
                <button onClick={() => handleBulkFill("A")} className="px-2.5 py-1 bg-blue-950/60 hover:bg-blue-900/60 text-blue-300 text-xs font-bold rounded-lg border border-blue-800/60 transition-colors cursor-pointer">A (Very Good)</button>
                <button onClick={() => handleBulkFill("B")} className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 text-xs font-bold rounded-lg border border-amber-800/60 transition-colors cursor-pointer">B (Good)</button>
                <button onClick={() => handleBulkFill("C")} className="px-2.5 py-1 bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 text-xs font-bold rounded-lg border border-rose-800/60 transition-colors cursor-pointer">C (Needs Attention)</button>
                <button onClick={() => handleBulkFill("")} className="px-2.5 py-1 bg-stone-900 hover:bg-stone-800 text-stone-400 text-xs font-bold rounded-lg border border-stone-700 transition-colors cursor-pointer">Clear</button>
              </div>
            </div>

            <div className="border border-stone-800 rounded-2xl bg-stone-900/60 p-4 space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                  <h4 className="font-bold text-blue-300 uppercase tracking-wider text-xs">1. Academic Subjects Evaluation</h4>
                  <span className="text-[11px] text-stone-400 font-mono">Terms: I • II • III • IV</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-2 bg-stone-950/80 p-3 rounded-xl border border-stone-800/80">
                    <div className="text-[11px] font-bold text-stone-400 flex justify-between px-1">
                      <span>SUBJECT / COMPONENT</span>
                      <div className="grid grid-cols-4 gap-1.5 w-72 text-center font-mono">
                        <span>T1</span><span>T2</span><span>T3</span><span>T4</span>
                      </div>
                    </div>
                    <div className="space-y-1.5 divide-y divide-stone-800/40">
                      {LOWER_PRIMARY_ACADEMIC_SUBJECTS.left.map((subj) =>
                        subj.components.map((comp) => {
                          const key = getLowerPrimaryAcademicKey(subj.subject, comp);
                          const g = studentData.assessments?.[key] || {};
                          const dual = getLowerPrimaryDualLabels(comp);
                          return (
                            <div key={key} className="flex items-center justify-between pt-1 text-xs gap-2">
                              <span className="font-semibold text-stone-200 truncate" title={key}>
                                <strong className="text-amber-300 font-normal">{subj.subject}:</strong> {comp}
                              </span>
                              <div className="grid grid-cols-4 gap-1.5 w-72 shrink-0">
                                {(["term1", "term2", "term3", "term4"] as const).map((term, idx) => {
                                  if (dual) {
                                    const [leftVal, rightVal] = parseDualValue(g[term]);
                                    return (
                                      <div
                                        key={term}
                                        className="flex items-center gap-0.5 bg-stone-900/70 border border-stone-800 rounded-md px-0.5 py-0.5"
                                      >
                                        <select
                                          value={leftVal}
                                          onChange={(e) => handleDualGradeChange(key, term, "left", e.target.value)}
                                          className="w-1/2 bg-stone-900 text-amber-300 font-bold rounded px-0 py-0.5 text-center text-[10px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${subj.subject} ${dual.left} — Term ${idx + 1}`}
                                          aria-label={`${subj.subject} ${dual.left} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                        <span className="text-stone-500 font-bold text-[10px] select-none">/</span>
                                        <select
                                          value={rightVal}
                                          onChange={(e) => handleDualGradeChange(key, term, "right", e.target.value)}
                                          className="w-1/2 bg-stone-900 text-amber-300 font-bold rounded px-0 py-0.5 text-center text-[10px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${subj.subject} ${dual.right} — Term ${idx + 1}`}
                                          aria-label={`${subj.subject} ${dual.right} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                      </div>
                                    );
                                  }
                                  return (
                                    <select
                                      key={term}
                                      value={g[term] || ""}
                                      onChange={(e) => handleGradeChange(key, term, e.target.value)}
                                      className="bg-stone-900 border border-stone-700 text-amber-300 font-bold rounded-md px-1 py-0.5 text-center text-xs focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                      title={`${subj.subject} ${comp} — Term ${idx + 1}`}
                                    >
                                      <option value="">—</option>
                                      <option value="A+">A+</option>
                                      <option value="A">A</option>
                                      <option value="B">B</option>
                                      <option value="C">C</option>
                                    </select>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 bg-stone-950/80 p-3 rounded-xl border border-stone-800/80">
                    <div className="text-[11px] font-bold text-stone-400 flex justify-between px-1">
                      <span>SUBJECT / COMPONENT</span>
                      <div className="grid grid-cols-4 gap-1.5 w-72 text-center font-mono">
                        <span>T1</span><span>T2</span><span>T3</span><span>T4</span>
                      </div>
                    </div>
                    <div className="space-y-1.5 divide-y divide-stone-800/40">
                      {LOWER_PRIMARY_ACADEMIC_SUBJECTS.right.map((subj) =>
                        subj.components.map((comp) => {
                          const key = getLowerPrimaryAcademicKey(subj.subject, comp);
                          const g = studentData.assessments?.[key] || {};
                          const dual = getLowerPrimaryDualLabels(comp);
                          return (
                            <div key={key} className="flex items-center justify-between pt-1 text-xs gap-2">
                              <span className="font-semibold text-stone-200 truncate" title={key}>
                                <strong className="text-amber-300 font-normal">{subj.subject}:</strong> {comp}
                              </span>
                              <div className="grid grid-cols-4 gap-1.5 w-72 shrink-0">
                                {(["term1", "term2", "term3", "term4"] as const).map((term, idx) => {
                                  if (dual) {
                                    const [leftVal, rightVal] = parseDualValue(g[term]);
                                    return (
                                      <div
                                        key={term}
                                        className="flex items-center gap-0.5 bg-stone-900/70 border border-stone-800 rounded-md px-0.5 py-0.5"
                                      >
                                        <select
                                          value={leftVal}
                                          onChange={(e) => handleDualGradeChange(key, term, "left", e.target.value)}
                                          className="w-1/2 bg-stone-900 text-amber-300 font-bold rounded px-0 py-0.5 text-center text-[10px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${subj.subject} ${dual.left} — Term ${idx + 1}`}
                                          aria-label={`${subj.subject} ${dual.left} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                        <span className="text-stone-500 font-bold text-[10px] select-none">/</span>
                                        <select
                                          value={rightVal}
                                          onChange={(e) => handleDualGradeChange(key, term, "right", e.target.value)}
                                          className="w-1/2 bg-stone-900 text-amber-300 font-bold rounded px-0 py-0.5 text-center text-[10px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${subj.subject} ${dual.right} — Term ${idx + 1}`}
                                          aria-label={`${subj.subject} ${dual.right} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                      </div>
                                    );
                                  }
                                  return (
                                    <select
                                      key={term}
                                      value={g[term] || ""}
                                      onChange={(e) => handleGradeChange(key, term, e.target.value)}
                                      className="bg-stone-900 border border-stone-700 text-amber-300 font-bold rounded-md px-1 py-0.5 text-center text-xs focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                      title={`${subj.subject} ${comp} — Term ${idx + 1}`}
                                    >
                                      <option value="">—</option>
                                      <option value="A+">A+</option>
                                      <option value="A">A</option>
                                      <option value="B">B</option>
                                      <option value="C">C</option>
                                    </select>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-stone-800">
                <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                  <h4 className="font-bold text-amber-300 uppercase tracking-wider text-xs">2. Developmental Domains &amp; Personal Traits</h4>
                  <span className="text-[11px] text-stone-400 font-mono">Terms: I • II • III • IV</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {LOWER_PRIMARY_DEVELOPMENTAL.map((domain) => (
                    <div key={domain.category} className="bg-stone-950/80 p-3 rounded-xl border border-stone-800/80 space-y-2">
                      <h5 className="font-bold text-stone-300 text-[11px] border-b border-stone-800/60 pb-1">{domain.category}</h5>
                      <div className="space-y-2">
                        {domain.items.map((item) => {
                          const g = studentData.assessments?.[item] || {};
                          const dual = getLowerPrimaryDualLabels(item);
                          return (
                            <div key={item} className="space-y-1">
                              <span className="block text-[10.5px] font-medium text-stone-300 truncate" title={item}>{item}</span>
                              {dual ? (
                                <div className="grid grid-cols-2 gap-1">
                                  {(["term1", "term2", "term3", "term4"] as const).map((term, idx) => {
                                    const [leftVal, rightVal] = parseDualValue(g[term]);
                                    return (
                                      <div
                                        key={term}
                                        className="flex items-center gap-0.5 bg-stone-900/70 border border-stone-800 rounded px-0.5 py-0.5"
                                      >
                                        <span className="text-[9px] text-stone-500 font-mono pl-0.5">T{idx + 1}</span>
                                        <select
                                          value={leftVal}
                                          onChange={(e) => handleDualGradeChange(item, term, "left", e.target.value)}
                                          className="flex-1 bg-stone-900 text-stone-200 font-bold rounded px-0 py-0.5 text-center text-[9.5px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${dual.left} — Term ${idx + 1}`}
                                          aria-label={`${dual.left} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                        <span className="text-stone-500 font-bold text-[10px] select-none">/</span>
                                        <select
                                          value={rightVal}
                                          onChange={(e) => handleDualGradeChange(item, term, "right", e.target.value)}
                                          className="flex-1 bg-stone-900 text-stone-200 font-bold rounded px-0 py-0.5 text-center text-[9.5px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                          title={`${dual.right} — Term ${idx + 1}`}
                                          aria-label={`${dual.right} Term ${idx + 1}`}
                                        >
                                          <option value="">—</option>
                                          <option value="A+">A+</option>
                                          <option value="A">A</option>
                                          <option value="B">B</option>
                                          <option value="C">C</option>
                                        </select>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="grid grid-cols-4 gap-1">
                                  {(["term1", "term2", "term3", "term4"] as const).map((term, idx) => (
                                    <select
                                      key={term}
                                      value={g[term] || ""}
                                      onChange={(e) => handleGradeChange(item, term, e.target.value)}
                                      className="bg-stone-900 border border-stone-700 text-stone-200 font-bold rounded px-0.5 py-0.5 text-center text-[10px] focus:ring-1 focus:ring-amber-500 focus:outline-none cursor-pointer"
                                      title={`Term ${idx + 1}`}
                                    >
                                      <option value="">—</option>
                                      <option value="A+">A+</option>
                                      <option value="A">A</option>
                                      <option value="B">B</option>
                                      <option value="C">C</option>
                                    </select>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-1">
              <div>
                <label className="block font-bold text-stone-300 mb-1">Teacher&apos;s Remark</label>
                <input
                  type="text"
                  value={studentData.teacherRemark || ""}
                  onChange={(e) => setStudentData((prev) => ({ ...prev, teacherRemark: e.target.value }))}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl px-2.5 py-1.5 font-medium text-stone-100 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  placeholder="e.g. CONFIDENT & OUTSTANDING"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-300 mb-1">Attendance Summary</label>
                <input
                  type="text"
                  value={studentData.attendance || ""}
                  onChange={(e) => setStudentData((prev) => ({ ...prev, attendance: e.target.value }))}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl px-2.5 py-1.5 font-medium text-stone-100 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  placeholder="e.g. 188 / 198 Days (95%)"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-300 mb-1">Result Status</label>
                <select
                  value={studentData.resultStatus || "ENROLLED"}
                  onChange={(e) => setStudentData((prev) => ({ ...prev, resultStatus: e.target.value }))}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl px-2.5 py-1.5 font-bold text-stone-100 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                >
                  <option value="ENROLLED">Enrolled (In Progress)</option>
                  <option value="PROMOTED">Promoted</option>
                  <option value="DETAINED">Detained / Repeat</option>
                  <option value="PASSED_OUT">Passed Out</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-stone-300 mb-1">Promoted To Class</label>
                <input
                  type="text"
                  value={studentData.promotedToClass ?? studentData.passedAndPromotedToClass ?? ""}
                  onChange={(e) =>
                    setStudentData((prev) => ({
                      ...prev,
                      promotedToClass: e.target.value,
                      passedAndPromotedToClass: e.target.value,
                    }))
                  }
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl px-2.5 py-1.5 font-medium text-stone-100 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  placeholder="e.g. Class 3"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-300 mb-1">School Reopen Date</label>
                <input
                  type="text"
                  value={studentData.schoolReopenOn || ""}
                  onChange={(e) => setStudentData((prev) => ({ ...prev, schoolReopenOn: e.target.value }))}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl px-2.5 py-1.5 font-medium text-stone-100 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  placeholder="e.g. 01.07.2027"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col items-center">
        <div
          className="transition-transform duration-150 origin-top flex justify-center shadow-2xl rounded-sm"
          style={{ transform: `scale(${scale})` }}
        >
          <div ref={printRef} className="bg-white">
            <LowerPrimaryReportCard data={studentData} />
          </div>
        </div>
      </main>
    </div>
  );
}
