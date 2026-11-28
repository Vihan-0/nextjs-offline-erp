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
  Award,
  Home,
  Save,
  Loader2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import {
  ClassIXReportCard,
  type ClassIXReportCardData,
  type TraitRating,
  CLASS_IX_SUBJECTS,
  getClassIXGrade,
} from "./ClassIXReportCard";
import {
  saveReportCardOverrideAction,
  updateStudentSubjectMark,
  updateStudentSoftSkillMark,
} from "@/actions/saveAccumulativeMarks";
import { evaluateMarkForAggregate, getSeniorClassHeaderLabel } from "@/lib/classHierarchy";

interface ClassIXReportCardClientProps {
  student: ClassIXReportCardData;
}

export function ClassIXReportCardClient({
  student: initialStudent,
}: ClassIXReportCardClientProps) {
  const router = useRouter();
  const [studentData, setStudentData] = useState<ClassIXReportCardData>(initialStudent);
  const [scale, setScale] = useState<number>(0.95);
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<string | null>(null);

  const hasMissingMarks = React.useMemo(() => {
    return CLASS_IX_SUBJECTS.some((subj) => {
      const m = initialStudent.subjectMarks?.[subj];
      return !m || m.annual === "" || m.annual === undefined;
    });
  }, [initialStudent]);
  const [isEditorOpen, setIsEditorOpen] = useState(hasMissingMarks);

  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ success: boolean; message: string } | null>(null);

  const printRef = useRef<HTMLDivElement>(null);
  const classTitle = getSeniorClassHeaderLabel(studentData.rawClassName || studentData.classAndSection);
  const resolvedClass = studentData.rawClassName || studentData.classAndSection || "Class 9";

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `${classTitle.replace(/\s+/g, "_")}_Report_Card_${studentData.srNumber}_${studentData.studentName.replace(/\s+/g, "_")}`,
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
        .class-ix-report-card-root {
          box-shadow: none !important;
          margin: 0 auto !important;
          page-break-inside: avoid !important;
          width: 100% !important;
          min-height: 100% !important;
        }
      }
    `,
  });

  const handleMarkChange = (
    subject: string,
    field: "assessment1" | "halfYearly" | "assessment2" | "annual",
    value: string
  ) => {
    setStudentData((prev) => {
      const current = prev.subjectMarks || {};
      const row = current[subject] || {};
      const trimmed = value.trim();
      const upper = trimmed.toUpperCase();
      const parsed =
        trimmed === ""
          ? ""
          : upper === "AB" || upper === "ML"
          ? upper
          : isNaN(Number(trimmed))
          ? value
          : Number(trimmed);

      const updatedRow = { ...row, [field]: parsed };

      const eA1 = evaluateMarkForAggregate(updatedRow.assessment1, undefined, 20);
      const eHy = evaluateMarkForAggregate(updatedRow.halfYearly, undefined, 80);
      const eA2 = evaluateMarkForAggregate(updatedRow.assessment2, undefined, 20);
      const eAnn = evaluateMarkForAggregate(updatedRow.annual, undefined, 80);

      const subjectEarned =
        (eA1.counted ? eA1.obtained : 0) +
        (eHy.counted ? eHy.obtained : 0) +
        (eA2.counted ? eA2.obtained : 0) +
        (eAnn.counted ? eAnn.obtained : 0);
      const subjectMax =
        (eA1.counted ? eA1.max : 0) +
        (eHy.counted ? eHy.max : 0) +
        (eA2.counted ? eA2.max : 0) +
        (eAnn.counted ? eAnn.max : 0);

      if (subjectMax > 0) {
        updatedRow.grandTotal = Math.round(subjectEarned * 10) / 10;
        updatedRow.grade = getClassIXGrade((subjectEarned / subjectMax) * 100);
      } else {
        updatedRow.grandTotal = "";
        updatedRow.grade = "";
      }

      return {
        ...prev,
        subjectMarks: { ...current, [subject]: updatedRow },
      };
    });
  };

  const handleMarkBlur = async (
    subject: string,
    field: "assessment1" | "halfYearly" | "assessment2" | "annual",
    value: string
  ) => {
    let examType = "Unit Test 1";
    let maxMarks = 20;
    if (field === "halfYearly") {
      examType = "Half Yearly";
      maxMarks = 80;
    } else if (field === "assessment2") {
      examType = "Unit Test 2";
      maxMarks = 20;
    } else if (field === "annual") {
      examType = "Annual";
      maxMarks = 80;
    }

    setAutoSaveStatus(`Syncing ${subject} (${examType})...`);
    try {
      const res = await updateStudentSubjectMark({
        studentSrNumber: studentData.srNumber,
        subjectId: subject,
        examType,
        marksObtained: value.trim() === "" ? null : value.trim(),
        maxMarks,
        className: resolvedClass,
        sessionYear: studentData.sessionYear || "2026-2027",
      });

      if (res.success) {
        setAutoSaveStatus(`Saved: ${subject} score live synced`);
        setTimeout(() => setAutoSaveStatus(null), 3000);
      } else {
        setAutoSaveStatus(`Error saving mark: ${res.error}`);
      }
    } catch {
      setAutoSaveStatus("Network error syncing mark");
    }
  };

  const handleProjectGradeChange = async (
    subject: string,
    term: "halfYearly" | "annual",
    grade: string
  ) => {
    setStudentData((prev) => {
      const current = prev.projectGrades || {};
      const row = current[subject] || {};
      return {
        ...prev,
        projectGrades: { ...current, [subject]: { ...row, [term]: grade } },
      };
    });

    setAutoSaveStatus(`Syncing Project: ${subject}...`);
    try {
      const res = await updateStudentSoftSkillMark({
        studentSrNumber: studentData.srNumber,
        skillName: `${subject} (Project)`,
        term: term === "halfYearly" ? "Half Yearly" : "Annual",
        grade,
        className: resolvedClass,
        sessionYear: studentData.sessionYear || "2026-2027",
      });

      if (res.success) {
        setAutoSaveStatus(`Saved: Project ${subject} (${grade || "cleared"}) synced`);
        setTimeout(() => setAutoSaveStatus(null), 3000);
      }
    } catch {
      setAutoSaveStatus("Network error syncing project grade");
    }
  };

  const handleTraitChange = async (
    trait: string,
    term: "halfYearly" | "annual",
    rating: TraitRating
  ) => {
    setStudentData((prev) => {
      const current = prev.personalityTraits || {};
      const row = current[trait] || {};
      return {
        ...prev,
        personalityTraits: { ...current, [trait]: { ...row, [term]: rating } },
      };
    });

    setAutoSaveStatus(`Syncing Trait: ${trait}...`);
    try {
      const res = await updateStudentSoftSkillMark({
        studentSrNumber: studentData.srNumber,
        skillName: trait,
        term: term === "halfYearly" ? "Half Yearly" : "Annual",
        grade: rating,
        className: resolvedClass,
        sessionYear: studentData.sessionYear || "2026-2027",
      });

      if (res.success) {
        setAutoSaveStatus(`Saved: ${trait} rating synced`);
        setTimeout(() => setAutoSaveStatus(null), 3000);
      }
    } catch {
      setAutoSaveStatus("Network error syncing trait");
    }
  };

  const handleSaveToDatabase = async () => {
    setIsSaving(true);
    setSaveStatus(null);

    try {
      // Pass explicit 20/80/20/80 maxMarks for Senior Wing
      const mappedMarks: Record<string, any> = {};
      if (studentData.subjectMarks) {
        Object.entries(studentData.subjectMarks).forEach(([subj, m]) => {
          mappedMarks[subj] = {
            ut1: m.assessment1,
            ut1Max: 20,
            halfYearly: m.halfYearly,
            halfYearlyMax: 80,
            ut2: m.assessment2,
            ut2Max: 20,
            annual: m.annual,
            annualMax: 80,
            grade: m.grade,
          };
        });
      }

      // Combine projectGrades (preserving "(Project)" suffix!) + personalityTraits into grades payload
      const combinedSoftSkills: Record<string, { halfYearly?: string; annual?: string }> = {};
      if (studentData.projectGrades) {
        Object.entries(studentData.projectGrades).forEach(([subj, pg]) => {
          combinedSoftSkills[`${subj} (Project)`] = {
            halfYearly: pg.halfYearly,
            annual: pg.annual,
          };
        });
      }
      if (studentData.personalityTraits) {
        Object.entries(studentData.personalityTraits).forEach(([trait, tr]) => {
          combinedSoftSkills[trait] = {
            halfYearly: tr.halfYearly,
            annual: tr.annual,
          };
        });
      }

      const result = await saveReportCardOverrideAction({
        srNumber: studentData.srNumber,
        className: resolvedClass,
        sessionYear: studentData.sessionYear || "2026-2027",
        subjectMarks: mappedMarks,
        grades: combinedSoftSkills,
        attendanceHalfYearly: studentData.attendanceHalfYearly || "",
        attendanceAnnual: studentData.attendanceAnnual || "",
        rankInClass: studentData.rankInClass || "",
        teacherRemark: studentData.teacherRemark || "",
        resultStatus: studentData.resultStatus,
        promotedToClass: studentData.promotedToClass ?? studentData.passedAndPromotedToClass ?? "",
      });

      if (result.success) {
        setSaveStatus({
          success: true,
          message: result.message || `${classTitle} report card saved to database.`,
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
    <div className="min-h-screen bg-stone-900 py-6 px-3 sm:px-6 flex flex-col items-center text-stone-100 pb-16 font-sans">
      <header className="w-full max-w-[210mm] mb-5 bg-stone-950/90 backdrop-blur-md rounded-2xl shadow-xl border border-stone-800 p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 sticky top-3 z-30 no-print">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <Link href="/" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-300 bg-stone-900 hover:bg-stone-800 transition-colors border border-stone-800">
            <Home className="w-3.5 h-3.5 text-stone-400" />
            <span className="hidden sm:inline">Home</span>
          </Link>
          <Link href={`/students/${encodeURIComponent(studentData.srNumber)}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-stone-300 bg-stone-900 hover:bg-stone-800 transition-colors border border-stone-800">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </Link>
          <div className="h-4 w-px bg-stone-800 hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
            <h1 className="text-sm sm:text-base font-extrabold text-stone-100 tracking-tight flex items-center gap-1.5 font-serif">
              <Award className="w-4 h-4 text-indigo-400" />
              <span>{classTitle} Progress Card</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="hidden md:flex items-center bg-stone-900 rounded-xl p-0.5 border border-stone-800">
            <button onClick={() => setScale((s) => Math.max(0.7, s - 0.05))} className="p-1.5 text-stone-400 hover:text-stone-100 hover:bg-stone-800 rounded-lg transition-colors cursor-pointer" title="Zoom Out"><ZoomOut className="w-3.5 h-3.5" /></button>
            <span className="text-[11px] font-mono font-bold px-1.5 text-stone-300">{Math.round(scale * 100)}%</span>
            <button onClick={() => setScale((s) => Math.min(1.2, s + 0.05))} className="p-1.5 text-stone-400 hover:text-stone-100 hover:bg-stone-800 rounded-lg transition-colors cursor-pointer" title="Zoom In"><ZoomIn className="w-3.5 h-3.5" /></button>
            <button onClick={() => setScale(0.95)} className="p-1.5 text-stone-500 hover:text-stone-300 hover:bg-stone-800 rounded-lg transition-colors border-l border-stone-800 ml-0.5 cursor-pointer" title="Reset Zoom"><RotateCcw className="w-3 h-3" /></button>
          </div>

          <button
            onClick={() => setIsEditMode(!isEditMode)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer print:hidden ${
              isEditMode
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-400 shadow-md ring-2 ring-indigo-400/40'
                : 'bg-stone-800 hover:bg-stone-700 text-stone-200 border-stone-700'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${isEditMode ? 'text-indigo-200' : 'text-indigo-400'}`} />
            <span>{isEditMode ? 'Edit Mode ON' : 'Edit Marks'}</span>
          </button>

          <button
            onClick={() => setIsEditorOpen(!isEditorOpen)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer print:hidden ${
              isEditorOpen
                ? 'bg-amber-950/60 text-amber-300 border-amber-800/60'
                : 'bg-stone-800 text-stone-200 border-stone-700 hover:bg-stone-700'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <span>{isEditorOpen ? 'Close Drawer' : 'Full Overrides'}</span>
            {isEditorOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={handleSaveToDatabase}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 border border-emerald-600 print:hidden"
          >
            {isSaving ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Saving...</span></> : <><Save className="w-3.5 h-3.5" /><span>Save &amp; Submit</span></>}
          </button>

          <button
            onClick={() => handlePrint()}
            className="inline-flex items-center gap-2 bg-[#0f2e60] hover:bg-[#1a3e7a] active:scale-95 text-white font-bold text-xs sm:text-sm px-4 py-1.5 sm:py-2 rounded-xl shadow-md transition-all cursor-pointer border border-blue-800 print:hidden"
          >
            <Printer className="w-4 h-4" />
            <span>Print Report</span>
          </button>
        </div>
      </header>

      {autoSaveStatus && (
        <div className="w-full max-w-[210mm] mb-3 px-4 py-2 bg-indigo-950/80 border border-indigo-700/70 text-indigo-200 text-xs font-bold rounded-xl flex items-center justify-between print:hidden shadow-md">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
            <span>{autoSaveStatus}</span>
          </div>
          <button onClick={() => setAutoSaveStatus(null)} className="text-stone-400 hover:text-white text-xs cursor-pointer">✕</button>
        </div>
      )}

      {saveStatus && (
        <div
          className={`w-full max-w-[210mm] mb-4 p-3.5 rounded-2xl text-xs font-bold flex items-center justify-between border no-print ${
            saveStatus.success ? "bg-emerald-950/80 text-emerald-200 border-emerald-800" : "bg-rose-950/80 text-rose-200 border-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {saveStatus.success ? <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />}
            <span>{saveStatus.message}</span>
          </div>
          <button type="button" onClick={() => setSaveStatus(null)} className="text-stone-400 hover:text-stone-200 font-bold p-1 cursor-pointer">✕</button>
        </div>
      )}

      {isEditorOpen && (
        <section className="w-full max-w-[210mm] mb-5 bg-stone-950 rounded-2xl shadow-2xl border border-stone-800 p-5 space-y-4 animate-in fade-in slide-in-from-top-3 duration-200 no-print text-stone-100">
          <div className="flex items-center justify-between border-b border-stone-800 pb-3 flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-black text-indigo-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                {classTitle} Evaluation Engine (20 / 80 / 20 / 80 Scale)
              </h2>
              <p className="text-xs text-stone-400">
                Adjust Assessment &amp; Exam marks, remarks, attendance, rank, and promotion status. Saves both project grades and personality traits.
              </p>
            </div>
            <button
              onClick={handleSaveToDatabase}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Changes to Database</span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-stone-400 font-bold font-mono">
              <span>SUBJECT</span>
              <div className="grid grid-cols-5 gap-2 text-center w-80">
                <span>ASS-1 (20)</span><span>HALF YR (80)</span><span>ASS-2 (20)</span><span>ANNUAL (80)</span><span>GRADE</span>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1 divide-y divide-stone-800/60">
              {CLASS_IX_SUBJECTS.map((subj) => {
                const mark = studentData.subjectMarks?.[subj] || {};
                return (
                  <div key={subj} className="flex items-center justify-between pt-1.5 text-xs">
                    <span className="font-bold text-stone-200 uppercase truncate max-w-[150px]">{subj}</span>
                    <div className="grid grid-cols-5 gap-2 w-80 items-center">
                      {(["assessment1", "halfYearly", "assessment2", "annual"] as const).map((field) => (
                        <input
                          key={field}
                          type="text"
                          placeholder="—"
                          value={mark[field] ?? ""}
                          onChange={(e) => handleMarkChange(subj, field, e.target.value)}
                          className="w-full px-1.5 py-1 text-center font-bold text-xs bg-stone-900 border border-stone-700 rounded-lg text-indigo-300 focus:border-indigo-500 focus:outline-none"
                        />
                      ))}
                      <input
                        type="text"
                        readOnly
                        tabIndex={-1}
                        value={mark.grade || "—"}
                        className="w-full px-1 py-1 text-center font-black text-xs bg-stone-950 border border-stone-800 rounded-lg text-emerald-400 cursor-default select-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-stone-800 pt-3 text-xs">
            <div className="space-y-2">
              <div>
                <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Teacher&apos;s Remark</label>
                <input
                  type="text"
                  value={studentData.teacherRemark || ""}
                  onChange={(e) => setStudentData((p) => ({ ...p, teacherRemark: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200 focus:border-indigo-500 focus:outline-none"
                  placeholder="e.g. Commendable academic progress"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Result Status</label>
                  <select
                    value={studentData.resultStatus || "ENROLLED"}
                    onChange={(e) => setStudentData((p) => ({ ...p, resultStatus: e.target.value }))}
                    className="w-full px-2 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200 font-bold"
                  >
                    <option value="ENROLLED">Enrolled</option>
                    <option value="PROMOTED">Promoted</option>
                    <option value="DETAINED">Detained</option>
                    <option value="PASSED_OUT">Passed Out</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Promoted To Class</label>
                  <input
                    type="text"
                    value={studentData.promotedToClass ?? studentData.passedAndPromotedToClass ?? ""}
                    onChange={(e) =>
                      setStudentData((p) => ({
                        ...p,
                        promotedToClass: e.target.value,
                        passedAndPromotedToClass: e.target.value,
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200"
                    placeholder="e.g. Class 10"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 content-start">
              <div>
                <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Class Rank</label>
                <input
                  type="text"
                  value={studentData.rankInClass || ""}
                  onChange={(e) => setStudentData((p) => ({ ...p, rankInClass: e.target.value }))}
                  className="w-full px-2 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200"
                  placeholder="e.g. 1st ( R )"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Attendance HY</label>
                <input
                  type="text"
                  value={studentData.attendanceHalfYearly || ""}
                  onChange={(e) => setStudentData((p) => ({ ...p, attendanceHalfYearly: e.target.value }))}
                  className="w-full px-2 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-stone-400 mb-0.5">Attendance Annual</label>
                <input
                  type="text"
                  value={studentData.attendanceAnnual || ""}
                  onChange={(e) => setStudentData((p) => ({ ...p, attendanceAnnual: e.target.value }))}
                  className="w-full px-2 py-1.5 text-xs bg-stone-900 border border-stone-700 rounded-lg text-stone-200"
                />
              </div>
            </div>
          </div>
        </section>
      )}

      <main className="w-full flex justify-center overflow-x-auto pb-12">
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: "top center",
            transition: "transform 0.15s ease-out",
          }}
          className="shadow-2xl rounded-sm transition-transform"
        >
          <div ref={printRef}>
            <ClassIXReportCard
              data={studentData}
              isEditable={isEditMode}
              onMarkChange={handleMarkChange}
              onMarkBlur={handleMarkBlur}
              onProjectGradeChange={handleProjectGradeChange}
              onTraitChange={handleTraitChange}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
