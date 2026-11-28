"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  saveAccumulativeMarksAction,
  SaveAccumulativeMarksPayload,
  StudentAccumulativeEntry,
} from "@/actions/saveAccumulativeMarks";
import {
  resolveClassIndex,
  areSessionsEqual,
  convertScoreOrGradeToLetterGrade,
  evaluateMarkForAggregate,
  getAvailableSessionYears,
  CURRENT_SESSION,
} from "@/lib/classHierarchy";
import { useReactToPrint } from "react-to-print";
import Link from "next/link";
import { PrintableMarksLedger } from "./PrintableMarksLedger";
import {
  Save,
  CheckCircle2,
  AlertCircle,
  Search,
  Sparkles,
  Download,
  Printer,
  Calendar,
  GraduationCap,
  BookOpen,
  Home,
  Users,
  Sliders,
} from "lucide-react";

export type RawStudentData = {
  id: string;
  srNumber: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string | null;
  distanceFromSchool: number | null;
  medicalConditions: string | null;
  fatherName: string;
  fatherQualification: string | null;
  motherName: string;
  motherQualification: string | null;
  sessions: {
    id: string;
    sessionYear: string;
    className: string;
    section: string | null;
    rollNumber: string | null;
    rank?: number | null;
    totalMeetingsPresent: number | null;
    totalMeetings: number | null;
    halfYearlyAttendance: number | null;
    annualAttendance: number | null;
    annualTotalDays: number | null;
    resultStatus: string | null;
    marks: {
      id: string;
      subjectName: string;
      examType: string;
      oralMarksObtained: number | null;
      writtenMarksObtained: number | null;
      totalMarksObtained: number | null;
      totalMaxMarks?: number | null;
      grade: string | null;
    }[];
    softSkills: {
      id: string;
      skillName: string;
      term: string;
      grade: string;
      remarks: string | null;
    }[];
  }[];
};

interface AccumulativeRegisterGridProps {
  initialStudents: RawStudentData[];
  defaultClass?: string;
  defaultSessionYear?: string;
}

// Complete 15-Class Hierarchy (Nursery - PP3 through Class 12)
export const CLASS_OPTIONS = [
  { label: "Nursery - PP3", format: "A" },
  { label: "LKG - PP2", format: "A" },
  { label: "UKG - PP1", format: "A" },
  { label: "Class 1", format: "A" },
  { label: "Class 2", format: "A" },
  { label: "Class 3", format: "B" },
  { label: "Class 4", format: "B" },
  { label: "Class 5", format: "B" },
  { label: "Class 6", format: "C" },
  { label: "Class 7", format: "C" },
  { label: "Class 8", format: "C" },
  { label: "Class 9", format: "C" },
  { label: "Class 10", format: "C" },
  { label: "Class 11", format: "C" },
  { label: "Class 12", format: "C" },
] as const;

export const TERMS_FORMAT_A = ["Term I", "Term II", "Term III", "Term IV", "All Terms"];
export const TERMS_FORMAT_BC = [
  "Unit Test 1",
  "Half Yearly",
  "Unit Test 2",
  "Annual",
  "All Terms (Consolidated)",
];

// Single Source of Truth for Subject Keys across Grid, Printable Ledger & CSV Export
export const FORMAT_A_SUBJECTS = [
  { key: "English - Literature", label: "Literature", shortLabel: "Eng Lit" },
  { key: "English - Language", label: "Language", shortLabel: "Eng Lang" },
  { key: "English - Writing / Dictation", label: "Writing/Dict", shortLabel: "Eng Dict" },
  { key: "English - Reading / Recitation", label: "Read/Recit", shortLabel: "Eng Read" },
  { key: "Hindi - Literature", label: "Lit", shortLabel: "Hin Lit" },
  { key: "Hindi - Language", label: "Lang", shortLabel: "Hin Lang" },
  { key: "Hindi - Writing / Dictation", label: "Writ/Dict", shortLabel: "Hin Dict" },
  { key: "Hindi - Reading / Recitation", label: "Read/Reci", shortLabel: "Hin Read" },
  { key: "Mathematics - Logic and calculation", label: "Logical Calc", shortLabel: "Math Logic" },
  { key: "Mathematics - Mental ability", label: "Mental Maths", shortLabel: "Math Mental" },
  { key: "Mathematics - Oral", label: "Oral", shortLabel: "Math Oral" },
  { key: "Environmental Education - Written", label: "Written", shortLabel: "EVS Wri" },
  { key: "Environmental Education - Oral", label: "Oral", shortLabel: "EVS Oral" },
  { key: "General Awareness - Written", label: "GK Written", shortLabel: "GK Wri" },
  { key: "General Awareness - Oral", label: "GK Oral", shortLabel: "GK Oral" },
  { key: "Computer - Theory/Practical", label: "Computer", shortLabel: "Comp" },
  { key: "Art & Craft", label: "Art/Craft", shortLabel: "Art" },
  { key: "PT/Game", label: "P.T.", shortLabel: "P.T." },
] as const;

export const FORMAT_B_SUBJECTS = [
  { key: "English Lit.", num: "1a", label: "Eng Lit.", shortLabel: "Eng Lit" },
  { key: "English Lang.", num: "1b", label: "Eng Lang.", shortLabel: "Eng Lng" },
  { key: "Hindi Lit.", num: "2a", label: "Hin Lit.", shortLabel: "Hin Lit" },
  { key: "Hindi Lang.", num: "2b", label: "Hin Lang.", shortLabel: "Hin Lng" },
  { key: "Mathematics", num: "3", label: "Maths", shortLabel: "Maths" },
  { key: "Science", num: "4", label: "Science", shortLabel: "Sci" },
  { key: "History & Civics", num: "5", label: "History", shortLabel: "Hist" },
  { key: "Geography", num: "6", label: "Geography", shortLabel: "Geo" },
  { key: "Computer", num: "7", label: "Computer", shortLabel: "Comp" },
  { key: "G.Knowledge", num: "8", label: "G.K", shortLabel: "G.K" },
  { key: "Sanskrit", num: "9", label: "Sanskrit", shortLabel: "Skt" },
  { key: "Art", num: "10", label: "Art", shortLabel: "Art" },
  { key: "P.T.", num: "11", label: "P.T.", shortLabel: "P.T." },
] as const;

export const FORMAT_C_SUBJECTS = [
  { key: "English Lit.", num: "1a", label: "Eng Lit.", shortLabel: "Eng Lit" },
  { key: "English Lang.", num: "1b", label: "Eng Lang.", shortLabel: "Eng Lng" },
  { key: "Hindi Lit.", num: "2a", label: "Hin Lit.", shortLabel: "Hin Lit" },
  { key: "Hindi Lang.", num: "2b", label: "Hin Lang.", shortLabel: "Hin Lng" },
  { key: "Mathematics- I", num: "3a", label: "Maths I", shortLabel: "M-I" },
  { key: "Mathematics- II", num: "3b", label: "Maths II", shortLabel: "M-II" },
  { key: "Physics", num: "4a", label: "Physics", shortLabel: "Phy" },
  { key: "Chemistry", num: "4b", label: "Chemistry", shortLabel: "Chm" },
  { key: "Biology", num: "4c", label: "Biology", shortLabel: "Bio" },
  { key: "History & Civics", num: "5", label: "History", shortLabel: "Hist" },
  { key: "Geography", num: "6", label: "Geography", shortLabel: "Geo" },
  { key: "Computer", num: "7", label: "Computer", shortLabel: "Comp" },
  { key: "G.Knowledge", num: "8", label: "G.K", shortLabel: "G.K" },
  { key: "Sanskrit", num: "9", label: "Sanskrit", shortLabel: "Skt" },
  { key: "Art", num: "10", label: "Art", shortLabel: "Art" },
  { key: "P.T.", num: "11", label: "P.T.", shortLabel: "P.T." },
] as const;

const VALID_LETTER_GRADES = new Set(["A+", "A", "B+", "B", "C+", "C", "D", "E"]);
const VALID_ATTENDANCE_CODES = new Set(["AB", "ML", "ABSENT", "LEAVE"]);

export interface MaxMarksConfig {
  ut1Max: number;
  halfYearlyMax: number;
  ut2Max: number;
  annualMax: number;
  oralMax: number;
  writtenMax: number;
}

export function calculateGradeFromPercentage(pct: number): string {
  if (isNaN(pct)) return "—";
  if (pct >= 91) return "A1";
  if (pct >= 81) return "A2";
  if (pct >= 71) return "B1";
  if (pct >= 61) return "B2";
  if (pct >= 51) return "C1";
  if (pct >= 41) return "C2";
  if (pct >= 33) return "D";
  if (pct >= 21) return "E1";
  return "E2";
}

function getTermMaxMarks(exam: string, cfg: MaxMarksConfig, format: string): number {
  if (format === "A") return cfg.annualMax || 100;
  const isUT = exam.includes("Unit") || exam.includes("UT");
  const isHY = exam.includes("Half") || exam.includes("HY");
  if (isUT) return exam.includes("2") ? cfg.ut2Max : cfg.ut1Max;
  if (isHY) return cfg.halfYearlyMax;
  return cfg.annualMax;
}

function getFormatCSubjectMax(subj: string, termMax: number): number {
  if (subj === "Mathematics- I" || subj === "Mathematics- II") {
    return Math.max(1, Math.round(termMax / 2));
  }
  if (subj === "Physics" || subj === "Chemistry" || subj === "Biology") {
    return Math.max(1, Math.round(termMax / 3));
  }
  return termMax;
}

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function AccumulativeRegisterGrid({
  initialStudents,
  defaultClass = "Class 3",
  defaultSessionYear = CURRENT_SESSION,
}: AccumulativeRegisterGridProps) {
  const router = useRouter();
  const [selectedClass, setSelectedClass] = useState(defaultClass);
  const [selectedSessionYear, setSelectedSessionYear] = useState(defaultSessionYear);
  const [searchQuery, setSearchQuery] = useState("");

  const sessionOptions = useMemo(
    () => getAvailableSessionYears(defaultSessionYear),
    [defaultSessionYear]
  );

  // Determine active register format
  const activeFormat = useMemo(() => {
    const found = CLASS_OPTIONS.find((c) => c.label.toUpperCase() === selectedClass.toUpperCase());
    return found?.format || "B";
  }, [selectedClass]);

  const [selectedTerm, setSelectedTerm] = useState<string>(
    activeFormat === "A" ? "Term I" : "Unit Test 1"
  );

  useEffect(() => {
    if (activeFormat === "A") {
      if (!TERMS_FORMAT_A.includes(selectedTerm)) setSelectedTerm("Term I");
    } else {
      if (!TERMS_FORMAT_BC.includes(selectedTerm)) setSelectedTerm("Unit Test 1");
    }
  }, [activeFormat, selectedTerm]);

  const parsePhysique = (medNotes: string | null) => {
    if (!medNotes) return { height: "", weight: "" };
    const match = medNotes.match(/\[Physique:\s*Ht\s*([^,]+)\s*cm,\s*Wt\s*([^\]]+)\s*kg\]/i);
    if (match) {
      return {
        height: match[1].trim() === "-" ? "" : match[1].trim(),
        weight: match[2].trim() === "-" ? "" : match[2].trim(),
      };
    }
    return { height: "", weight: "" };
  };

  const [gridData, setGridData] = useState<Record<string, any>>({});
  const [hasChanges, setHasChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [maxMarksConfig, setMaxMarksConfig] = useState<MaxMarksConfig>({
    ut1Max: 30,
    halfYearlyMax: 70,
    ut2Max: 30,
    annualMax: 70,
    oralMax: 20,
    writtenMax: 80,
  });
  const [saveStatus, setSaveStatus] = useState<{
    type: "success" | "error" | null;
    message: string;
  }>({ type: null, message: "" });

  // Dedicated Print Ledger Ref
  const printLedgerRef = useRef<HTMLDivElement>(null);
  const handlePrintLedger = useReactToPrint({
    contentRef: printLedgerRef,
    documentTitle: `Marks_Register_${selectedClass.replace(/[^a-zA-Z0-9]/g, "_")}_${selectedSessionYear}`,
    pageStyle: `
      @page {
        size: A4 landscape;
        margin: 5mm;
      }
      @media print {
        html, body {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          background: #ffffff !important;
          margin: 0 !important;
          padding: 0 !important;
        }
      }
    `,
  });

  // Strictly filter students belonging to BOTH selectedClass AND selectedSessionYear
  const filteredStudents = useMemo(() => {
    return initialStudents.filter((student) => {
      const hasMatchingSession = student.sessions.some(
        (s) =>
          resolveClassIndex(s.className) === resolveClassIndex(selectedClass) &&
          areSessionsEqual(s.sessionYear, selectedSessionYear)
      );
      if (!hasMatchingSession) return false;

      const fullName = student.fullName.toLowerCase();
      const q = searchQuery.trim().toLowerCase();
      return q === "" || fullName.includes(q) || student.srNumber.toLowerCase().includes(q);
    });
  }, [initialStudents, selectedClass, selectedSessionYear, searchQuery]);

  // Initialize gridData ONLY from each student's exact matching session (NEVER student.sessions[0] fallback!)
  useEffect(() => {
    const newGrid: Record<string, any> = {};

    initialStudents.forEach((student) => {
      const activeSession = student.sessions.find(
        (s) =>
          areSessionsEqual(s.sessionYear, selectedSessionYear) &&
          resolveClassIndex(s.className) === resolveClassIndex(selectedClass)
      );

      if (!activeSession) return;

      const { height, weight } = parsePhysique(student.medicalConditions);

      const marksMap: Record<
        string,
        { oral?: number | string; written?: number | string; total?: number | string; grade?: string }
      > = {};

      if (activeSession.marks) {
        activeSession.marks.forEach((m) => {
          const key = `${m.subjectName}__${m.examType}`;
          // Preserve AB / ML / Letter Grades cleanly when totalMarksObtained is null!
          const displayTotal =
            m.totalMarksObtained !== null && m.totalMarksObtained !== undefined
              ? m.totalMarksObtained
              : m.grade || "";

          marksMap[key] = {
            oral: m.oralMarksObtained !== null && m.oralMarksObtained !== undefined ? m.oralMarksObtained : "",
            written: m.writtenMarksObtained !== null && m.writtenMarksObtained !== undefined ? m.writtenMarksObtained : "",
            total: displayTotal,
            grade: m.grade || "",
          };
        });

        // Graceful backward compatibility: if legacy "English__<term>" or "Hindi__<term>" exists
        // and "English Lit.__<term>" / "Hindi Lit.__<term>" is empty, surface it in English Lit. / Hindi Lit.
        activeSession.marks.forEach((m) => {
          if (m.subjectName === "English" && !marksMap[`English Lit.__${m.examType}`]) {
            marksMap[`English Lit.__${m.examType}`] = { ...marksMap[`English__${m.examType}`] };
          }
          if (m.subjectName === "Hindi" && !marksMap[`Hindi Lit.__${m.examType}`]) {
            marksMap[`Hindi Lit.__${m.examType}`] = { ...marksMap[`Hindi__${m.examType}`] };
          }
        });
      }

      const softSkillsMap: Record<string, string> = {};
      if (activeSession.softSkills) {
        activeSession.softSkills.forEach((sk) => {
          softSkillsMap[`${sk.skillName}__${sk.term}`] = sk.grade;
        });
      }

      newGrid[student.srNumber] = {
        srNumber: student.srNumber,
        fullName: student.fullName,
        dateOfBirth: student.dateOfBirth,
        rollNumber: activeSession.rollNumber || "",
        rank: activeSession.rank ?? null,
        bloodGroup: student.bloodGroup || "",
        height: height || "",
        weight: weight || "",
        distanceFromSchool:
          student.distanceFromSchool !== null && student.distanceFromSchool !== undefined
            ? student.distanceFromSchool
            : "",
        fatherName: student.fatherName || "",
        fatherQualification: student.fatherQualification || "",
        motherName: student.motherName || "",
        motherQualification: student.motherQualification || "",
        attendancePresent:
          activeSession.totalMeetingsPresent !== null && activeSession.totalMeetingsPresent !== undefined
            ? activeSession.totalMeetingsPresent
            : activeSession.annualAttendance ?? "",
        attendanceTotal:
          activeSession.totalMeetings !== null && activeSession.totalMeetings !== undefined
            ? activeSession.totalMeetings
            : activeSession.annualTotalDays ?? 200,
        resultStatus: activeSession.resultStatus || "ENROLLED",
        marks: marksMap,
        softSkills: softSkillsMap,
      };
    });

    setGridData(newGrid);
    setHasChanges(false);
  }, [initialStudents, selectedClass, selectedSessionYear]);

  const handleCellChange = (srNumber: string, fieldPath: string, value: any) => {
    setGridData((prev) => {
      const existing = prev[srNumber];
      if (!existing) return prev;
      const studentData = { ...existing };

      if (fieldPath.includes(".")) {
        const [parent, child, sub] = fieldPath.split(".");
        if (sub) {
          studentData[parent] = {
            ...studentData[parent],
            [child]: {
              ...(studentData[parent]?.[child] || {}),
              [sub]: value,
            },
          };
        } else {
          studentData[parent] = {
            ...studentData[parent],
            [child]: value,
          };
        }
      } else {
        studentData[fieldPath] = value;
      }

      return {
        ...prev,
        [srNumber]: studentData,
      };
    });
    setHasChanges(true);
  };

  // Bulk Save Handler — STRICTLY validates & submits ONLY filteredStudents (NEVER whole school!)
  const handleSave = async () => {
    if (filteredStudents.length === 0) {
      setSaveStatus({ type: "error", message: "No students visible in the selected Class & Session to save." });
      return;
    }

    setIsSaving(true);
    setSaveStatus({ type: null, message: "" });

    try {
      const targetRows = filteredStudents
        .map((s) => gridData[s.srNumber])
        .filter(Boolean);

      // 1. Pre-validation strictly on filteredStudents
      for (const st of targetRows) {
        if (st.marks) {
          for (const [key, val] of Object.entries(st.marks as Record<string, any>)) {
            const [subj, exam] = key.split("__");
            if (!subj || !exam) continue;
            // Skip legacy alias keys if split English Lit. / Hindi Lit. is present
            if ((subj === "English" || subj === "Hindi") && activeFormat !== "A") continue;

            const baseMax = getTermMaxMarks(exam, maxMarksConfig, activeFormat);
            const maxForCell = activeFormat === "C" ? getFormatCSubjectMax(subj, baseMax) : baseMax;

            const checkField = (v: any, fieldLabel: string, maxLimit?: number) => {
              if (v === "" || v === undefined || v === null) return null;
              if (typeof v === "string") {
                const s = v.trim().toUpperCase();
                if (VALID_ATTENDANCE_CODES.has(s)) return null;
                if (activeFormat === "A" && (VALID_LETTER_GRADES.has(s) || subj === "Quality of Home Work")) {
                  return null;
                }
              }
              const num = typeof v === "number" ? v : parseFloat(String(v).trim());
              if (isNaN(num)) {
                return `${fieldLabel} for ${subj} has invalid value ("${v}"). Enter a number, AB, or ML${activeFormat === "A" ? ", or letter grade (A+ to E)" : ""}.`;
              }
              if (num < 0) {
                return `${fieldLabel} for ${subj} cannot be negative (${num}).`;
              }
              if (maxLimit !== undefined && num > maxLimit) {
                return `${fieldLabel} for ${subj} (${exam}) cannot exceed max marks (${maxLimit}, entered: ${num}).`;
              }
              return null;
            };

            const errOral = checkField(val.oral, "Oral marks", maxMarksConfig.oralMax);
            if (errOral) {
              setSaveStatus({ type: "error", message: `Validation Error for ${st.fullName || st.srNumber}: ${errOral}` });
              setIsSaving(false);
              return;
            }
            const errWritten = checkField(val.written, "Written marks", maxMarksConfig.writtenMax);
            if (errWritten) {
              setSaveStatus({ type: "error", message: `Validation Error for ${st.fullName || st.srNumber}: ${errWritten}` });
              setIsSaving(false);
              return;
            }
            const errTotal = checkField(val.total, "Marks", maxForCell);
            if (errTotal) {
              setSaveStatus({ type: "error", message: `Validation Error for ${st.fullName || st.srNumber}: ${errTotal}` });
              setIsSaving(false);
              return;
            }
          }
        }
      }

      // 2. Build payload strictly from filteredStudents
      const studentEntries: StudentAccumulativeEntry[] = targetRows.map((st: any) => {
        const markItems: StudentAccumulativeEntry["marks"] = [];

        if (st.marks) {
          Object.entries(st.marks).forEach(([key, val]: [string, any]) => {
            const [subjectName, examType] = key.split("__");
            if (!subjectName || !examType) return;
            // Avoid duplicating legacy alias keys on Format B/C
            if ((subjectName === "English" || subjectName === "Hindi") && activeFormat !== "A") return;

            const extractNonNumericGrade = (v: any): string | null => {
              if (typeof v !== "string") return null;
              const s = v.trim().toUpperCase();
              if (!s) return null;
              if (s === "AB" || s === "ABSENT") return "AB";
              if (s === "ML" || s === "LEAVE") return "ML";
              if (activeFormat === "A" && VALID_LETTER_GRADES.has(s)) return s;
              if (subjectName === "Quality of Home Work" && isNaN(parseFloat(s))) return v.trim();
              return null;
            };

            const parseScore = (v: any): number | null => {
              if (v === "" || v === undefined || v === null) return null;
              if (extractNonNumericGrade(v)) return null;
              const p = typeof v === "number" ? v : parseFloat(String(v).trim());
              return isNaN(p) ? null : p;
            };

            const oral = parseScore(val.oral);
            const written = parseScore(val.written);
            const rawTotal = parseScore(val.total);

            const total =
              rawTotal !== null
                ? rawTotal
                : oral !== null || written !== null
                ? (oral ?? 0) + (written ?? 0)
                : null;

            const baseMax = getTermMaxMarks(examType, maxMarksConfig, activeFormat);
            const maxForCell = activeFormat === "C" ? getFormatCSubjectMax(subjectName, baseMax) : baseMax;

            const specialGrade =
              extractNonNumericGrade(val.total) ||
              extractNonNumericGrade(val.written) ||
              extractNonNumericGrade(val.oral);

            // Compute auto-grade if numeric score present, or keep specialGrade, or null if cell was cleared!
            let finalGrade: string | null = null;
            if (specialGrade) {
              finalGrade = specialGrade;
            } else if (total !== null && maxForCell > 0) {
              const pct = (total / maxForCell) * 100;
              finalGrade =
                activeFormat === "A"
                  ? convertScoreOrGradeToLetterGrade(pct)
                  : calculateGradeFromPercentage(pct);
            }

            markItems.push({
              subjectName,
              examType,
              oralMarksObtained: oral,
              oralMaxMarks: oral !== null ? maxMarksConfig.oralMax : null,
              writtenMarksObtained: written,
              writtenMaxMarks: written !== null ? maxMarksConfig.writtenMax : null,
              totalMarksObtained: total,
              totalMaxMarks: maxForCell,
              grade: finalGrade,
            });
          });
        }

        const skillItems: { skillName: string; term: string; grade: string; remarks?: string | null }[] = [];
        if (st.softSkills) {
          Object.entries(st.softSkills).forEach(([key, grade]: [string, any]) => {
            const [skillName, term] = key.split("__");
            if (skillName && term && grade) {
              skillItems.push({ skillName, term, grade: String(grade) });
            }
          });
        }

        return {
          srNumber: st.srNumber,
          rollNumber: st.rollNumber || undefined,
          bloodGroup: st.bloodGroup || undefined,
          height: st.height || undefined,
          weight: st.weight || undefined,
          distanceFromSchool:
            st.distanceFromSchool !== "" && st.distanceFromSchool !== undefined
              ? parseFloat(st.distanceFromSchool)
              : null,
          fatherQualification: st.fatherQualification || undefined,
          motherQualification: st.motherQualification || undefined,
          resultStatus: st.resultStatus || "ENROLLED",
          attendancePresent:
            st.attendancePresent !== "" && st.attendancePresent !== undefined
              ? parseInt(st.attendancePresent, 10)
              : null,
          attendanceTotal:
            st.attendanceTotal !== "" && st.attendanceTotal !== undefined
              ? parseInt(st.attendanceTotal, 10)
              : null,
          marks: markItems,
          softSkills: skillItems,
        };
      });

      const payload: SaveAccumulativeMarksPayload = {
        sessionYear: selectedSessionYear,
        className: selectedClass,
        students: studentEntries,
      };

      const result = await saveAccumulativeMarksAction(payload);

      if (result.success) {
        setSaveStatus({
          type: "success",
          message: result.message || "Accumulative Marks Register saved successfully!",
        });
        setHasChanges(false);
        // Sync server props so switching classes/sessions never reverts newly saved marks!
        router.refresh();
      } else {
        setSaveStatus({
          type: "error",
          message: result.error || "Failed to save register.",
        });
      }
    } catch (err: any) {
      setSaveStatus({
        type: "error",
        message: err.message || "An unexpected error occurred while saving.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Keyboard shortcut Ctrl+S / Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  // Real CSV Export (actual student marks per subject, totals, %, grades, attendance, result & stats)
  const exportToCSV = () => {
    if (filteredStudents.length === 0) return;

    const termsToExport =
      activeFormat === "A"
        ? selectedTerm === "All Terms"
          ? ["Term I", "Term II", "Term III", "Term IV"]
          : [selectedTerm]
        : selectedTerm === "All Terms (Consolidated)"
        ? ["Unit Test 1", "Half Yearly", "Unit Test 2", "Annual"]
        : [selectedTerm];

    const subjects =
      activeFormat === "A"
        ? [...FORMAT_A_SUBJECTS, { key: "Quality of Home Work", label: "Homework Quality", shortLabel: "HW" }]
        : activeFormat === "B"
        ? FORMAT_B_SUBJECTS
        : FORMAT_C_SUBJECTS;

    const headers = [
      "S.R. No",
      "Roll No",
      "Student Name",
      "Class",
      "Session",
      "Term",
      ...subjects.map((s) => s.shortLabel),
      "Total Obtained",
      "Max Marks",
      "Percentage",
      "Grade",
      "Class Rank",
      "Attendance Present",
      "Attendance Total",
      "Result Status",
      "Blood Group",
      "Height (cm)",
      "Weight (kg)",
      "Distance (km)",
      "Father Qual",
      "Mother Qual",
    ];

    const csvRows: string[] = [headers.map(csvEscape).join(",")];

    filteredStudents.forEach((st) => {
      const data = gridData[st.srNumber] || {};
      termsToExport.forEach((term) => {
        const baseMax = getTermMaxMarks(term, maxMarksConfig, activeFormat);
        let totalObtained = 0;
        let totalMax = 0;

        const subjectCells = subjects.map((sub) => {
          const mObj = data.marks?.[`${sub.key}__${term}`];
          const val =
            mObj?.total !== "" && mObj?.total !== undefined && mObj?.total !== null
              ? mObj.total
              : mObj?.grade || "";

          if (sub.key !== "Quality of Home Work") {
            const cellMax = activeFormat === "C" ? getFormatCSubjectMax(sub.key, baseMax) : baseMax;
            const evalRes = evaluateMarkForAggregate(mObj?.total, mObj?.grade, cellMax);
            if (evalRes.counted) {
              totalObtained += evalRes.obtained;
              totalMax += evalRes.max;
            }
          }
          return val;
        });

        const pctNum = totalMax > 0 ? (totalObtained / totalMax) * 100 : null;
        const pctStr = pctNum !== null ? `${pctNum.toFixed(1)}%` : "";
        const gradeStr =
          pctNum !== null
            ? activeFormat === "A"
              ? convertScoreOrGradeToLetterGrade(pctNum)
              : calculateGradeFromPercentage(pctNum)
            : "";

        const row = [
          st.srNumber,
          data.rollNumber || "",
          data.fullName || st.fullName,
          selectedClass,
          selectedSessionYear,
          term,
          ...subjectCells,
          totalMax > 0 ? totalObtained : "",
          totalMax > 0 ? totalMax : "",
          pctStr,
          gradeStr,
          data.rank ? `#${data.rank}` : "",
          data.attendancePresent ?? "",
          data.attendanceTotal ?? "",
          data.resultStatus || "ENROLLED",
          data.bloodGroup || "",
          data.height || "",
          data.weight || "",
          data.distanceFromSchool ?? "",
          data.fatherQualification || "",
          data.motherQualification || "",
        ];

        csvRows.push(row.map(csvEscape).join(","));
      });
    });

    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `Marks_Register_${selectedClass.replace(/\s+/g, "_")}_${selectedSessionYear}_${selectedTerm.replace(/\s+/g, "_")}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col min-h-screen bg-stone-100 text-stone-900 font-sans pb-24">
      {/* Top Header & Navigation Banner */}
      <header className="bg-white border-b border-stone-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1920px] mx-auto px-4 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0f2e60] text-white flex items-center justify-center shadow-xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black text-stone-900 tracking-tight uppercase">
                  Accumulative Marks Register
                </h1>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#0f2e60] border border-blue-200">
                  Format {activeFormat} •{" "}
                  {activeFormat === "A"
                    ? "Nursery – Class II"
                    : activeFormat === "B"
                    ? "Classes III – V"
                    : "Classes VI – XII"}
                </span>
              </div>
              <p className="text-xs text-stone-500 font-medium">
                Class-scoped ledger with AB/0 denominator integrity, auto class ranking, and full CSV &amp; A4 landscape print export
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-300 rounded-lg transition-colors shadow-xs"
            >
              <Home className="w-3.5 h-3.5 text-stone-700" />
              <span>Home</span>
            </Link>
            <Link
              href="/directory"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-300 rounded-lg transition-colors shadow-xs"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Directory</span>
            </Link>
            <Link
              href="/promotions"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors shadow-xs"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Promotions</span>
            </Link>
            <button
              type="button"
              onClick={exportToCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-300 rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrintLedger()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0f2e60] hover:bg-[#153a77] rounded-lg transition-colors shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Register</span>
            </button>
          </div>
        </div>

        {/* Dynamic Controls Bar */}
        <div className="bg-stone-50 border-t border-stone-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* Class Dropdown (All 15 Classes) */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-lg border border-stone-300 shadow-xs">
              <GraduationCap className="w-4 h-4 text-[#0f2e60]" />
              <span className="font-bold text-stone-600">Class:</span>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="bg-transparent font-bold text-stone-900 focus:outline-none cursor-pointer pr-2"
              >
                {CLASS_OPTIONS.map((c) => (
                  <option key={c.label} value={c.label}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Term Dropdown */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-lg border border-stone-300 shadow-xs">
              <Calendar className="w-4 h-4 text-indigo-600" />
              <span className="font-bold text-stone-600">Term / Exam:</span>
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
                className="bg-transparent font-bold text-stone-900 focus:outline-none cursor-pointer pr-2"
              >
                {(activeFormat === "A" ? TERMS_FORMAT_A : TERMS_FORMAT_BC).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Dynamic Session Year */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-lg border border-stone-300 shadow-xs">
              <span className="font-bold text-stone-600">Session:</span>
              <select
                value={selectedSessionYear}
                onChange={(e) => setSelectedSessionYear(e.target.value)}
                className="bg-transparent font-bold text-stone-900 focus:outline-none cursor-pointer"
              >
                {sessionOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400" />
            <input
              type="text"
              placeholder="Search student or S.R. No..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-stone-300 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
        </div>
      </header>

      {/* Max Marks Configuration Bar */}
      <div className="mx-4 sm:mx-6 mt-3 bg-white rounded-2xl border border-stone-300 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-200">
          <div>
            <h3 className="text-xs font-black text-stone-900 uppercase tracking-wide flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#0f2e60]" />
              <span>Examination Out-Of / Maximum Marks Configuration</span>
            </h3>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Blank cells are excluded mid-year; <strong>0</strong> and <strong>AB</strong> count in the denominator (0 / Max); <strong>ML</strong> (Medical Leave) is excused.
            </p>
          </div>
          <span className="text-[11px] font-bold text-blue-900 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
            Active: Format {activeFormat} • {selectedTerm}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">UT 1 Max</label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxMarksConfig.ut1Max}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, ut1Max: parseInt(e.target.value) || 30 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">Half Yearly Max</label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxMarksConfig.halfYearlyMax}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, halfYearlyMax: parseInt(e.target.value) || 70 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">UT 2 Max</label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxMarksConfig.ut2Max}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, ut2Max: parseInt(e.target.value) || 30 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">Annual / Term Max</label>
            <input
              type="number"
              min="1"
              max="100"
              value={maxMarksConfig.annualMax}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, annualMax: parseInt(e.target.value) || 70 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">Oral Max</label>
            <input
              type="number"
              min="0"
              max="50"
              value={maxMarksConfig.oralMax}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, oralMax: parseInt(e.target.value) || 20 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-stone-600 mb-1">Written Max</label>
            <input
              type="number"
              min="0"
              max="100"
              value={maxMarksConfig.writtenMax}
              onChange={(e) => setMaxMarksConfig((p) => ({ ...p, writtenMax: parseInt(e.target.value) || 80 }))}
              className="w-full text-center font-mono font-bold py-1 px-2 border border-stone-300 rounded-lg bg-stone-50 text-stone-900 focus:bg-white focus:ring-1 focus:ring-[#0f2e60]"
            />
          </div>
        </div>
      </div>

      {/* Save Status Banner */}
      {saveStatus.type && (
        <div
          className={`mx-4 sm:mx-6 mt-3 p-3 rounded-lg flex items-center gap-2.5 text-xs font-semibold shadow-xs ${
            saveStatus.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-red-50 text-red-800 border border-red-200"
          }`}
        >
          {saveStatus.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{saveStatus.message}</span>
        </div>
      )}

      {/* Excel-like Data Grid Container */}
      <main className="flex-1 px-4 sm:px-6 py-4">
        <div className="bg-white rounded-xl border border-stone-300 shadow-sm overflow-hidden flex flex-col">
          <div className="bg-stone-50 border-b border-stone-200 px-4 py-2 flex items-center justify-between text-[11px] text-stone-600 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>
                <strong>Excel Grid Mode:</strong> Saves strictly the{" "}
                <strong>{filteredStudents.length}</strong> scholar(s) in{" "}
                <strong>{selectedClass} ({selectedSessionYear})</strong> and recalculates class ranks automatically.
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span>
                Enrolled in View: <strong>{filteredStudents.length}</strong>
              </span>
              {hasChanges && (
                <span className="inline-flex items-center gap-1 font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                  Unsaved Changes
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-250px)]">
            {activeFormat === "A" && (
              <FormatAGridTable
                students={filteredStudents}
                gridData={gridData}
                selectedTerm={selectedTerm}
                maxMarksConfig={maxMarksConfig}
                onCellChange={handleCellChange}
              />
            )}
            {activeFormat === "B" && (
              <FormatBGridTable
                students={filteredStudents}
                gridData={gridData}
                selectedTerm={selectedTerm}
                maxMarksConfig={maxMarksConfig}
                onCellChange={handleCellChange}
              />
            )}
            {activeFormat === "C" && (
              <FormatCGridTable
                students={filteredStudents}
                gridData={gridData}
                selectedTerm={selectedTerm}
                maxMarksConfig={maxMarksConfig}
                onCellChange={handleCellChange}
              />
            )}
          </div>
        </div>
      </main>

      {/* Sticky Bottom Save Bar */}
      <footer className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-stone-300 shadow-lg px-6 py-3 z-40 flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs text-stone-600">
          <span className="hidden sm:inline">
            Class: <strong className="text-stone-900">{selectedClass}</strong> • Term:{" "}
            <strong className="text-stone-900">{selectedTerm}</strong> • Year:{" "}
            <strong className="text-stone-900">{selectedSessionYear}</strong>
          </span>
          <span className="text-stone-400">|</span>
          <span className="font-mono text-[11px] bg-stone-100 px-2 py-0.5 rounded border border-stone-200 text-stone-500">
            Ctrl + S to Quick Save
          </span>
        </div>

        <div className="flex items-center gap-3">
          {hasChanges && (
            <span className="text-xs font-bold text-amber-600 animate-pulse">
              ● Unsaved modifications
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || filteredStudents.length === 0}
            className="inline-flex items-center gap-2 bg-[#0f2e60] hover:bg-[#1a3e7a] text-white px-6 py-2.5 rounded-lg text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSaving ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Saving &amp; Ranking...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Class Marks ({filteredStudents.length})</span>
              </>
            )}
          </button>
        </div>
      </footer>

      {/* Hidden Printable Landscape Ledger Area */}
      <div className="hidden">
        <div ref={printLedgerRef}>
          <PrintableMarksLedger
            selectedClass={selectedClass}
            selectedSessionYear={selectedSessionYear}
            selectedTerm={selectedTerm}
            activeFormat={activeFormat}
            maxMarksConfig={maxMarksConfig}
            students={filteredStudents}
            gridData={gridData}
          />
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// FORMAT A GRID (Nursery to Class II — Full Multi-Term Support)
// -------------------------------------------------------------
function FormatAGridTable({
  students,
  gridData,
  selectedTerm,
  maxMarksConfig,
  onCellChange,
}: {
  students: RawStudentData[];
  gridData: Record<string, any>;
  selectedTerm: string;
  maxMarksConfig: MaxMarksConfig;
  onCellChange: (srNumber: string, path: string, val: any) => void;
}) {
  const termsToDisplay =
    selectedTerm === "All Terms"
      ? ["Term I", "Term II", "Term III", "Term IV"]
      : [selectedTerm];

  const termMax = maxMarksConfig.annualMax || 100;

  return (
    <table className="w-full text-left text-xs border-collapse font-sans min-w-[2500px]">
      <thead className="sticky top-0 bg-stone-100 z-20 shadow-[0_1px_0_0_#d6d3d1]">
        <tr className="border-b border-stone-300 text-stone-700 font-bold uppercase text-[11px] text-center">
          <th className="sticky left-0 bg-stone-100 z-30 px-3 py-2 border-r border-stone-300 min-w-[70px]">S.R. No.</th>
          <th className="sticky left-[70px] bg-stone-100 z-30 px-2 py-2 border-r border-stone-300 min-w-[60px]">Roll No</th>
          <th className="sticky left-[130px] bg-stone-100 z-30 px-4 py-2 border-r-2 border-stone-400 min-w-[170px] text-left">Student Name</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[85px] bg-blue-50 text-blue-950">Term</th>
          <th colSpan={4} className="px-2 py-2 border-r border-stone-300 bg-blue-50/70 text-blue-950">(1) ENGLISH</th>
          <th colSpan={4} className="px-2 py-2 border-r border-stone-300 bg-amber-50/70 text-amber-950">(2) HINDI</th>
          <th colSpan={3} className="px-2 py-2 border-r border-stone-300 bg-emerald-50/70 text-emerald-950">(3) MATHS</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 bg-teal-50/70 text-teal-950">(4) E.V.S</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 bg-purple-50/70 text-purple-950">(5) G.K.</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[85px] bg-stone-50">(6) COMP</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px] bg-stone-50">(7) ART</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[70px] bg-stone-50">(8) P.T.</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[95px] bg-stone-50">(9) Quality HW</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px] bg-amber-50/70 text-amber-950 font-bold">Total</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px] bg-amber-50/70 text-amber-950 font-bold">% &amp; Grade</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 min-w-[130px] bg-stone-50">(10) Attendance</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[100px] bg-stone-50">(11) Status</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px] bg-rose-50/60 text-rose-950">(12) Blood</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">(13) Ht</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">(14) Wt</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[85px] bg-rose-50/60 text-rose-950">(15) Dist</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">(16) Father Qual</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">(17) Mother Qual</th>
        </tr>

        <tr className="border-b border-stone-300 text-stone-600 font-semibold text-[10px] text-center bg-stone-50">
          <th className="sticky left-0 bg-stone-100 z-30 border-r border-stone-300" />
          <th className="sticky left-[70px] bg-stone-100 z-30 border-r border-stone-300" />
          <th className="sticky left-[130px] bg-stone-100 z-30 border-r-2 border-stone-400" />
          <th className="border-r border-stone-300" />
          {FORMAT_A_SUBJECTS.map((s) => (
            <th key={s.key} className="px-1.5 py-1 border-r border-stone-200 min-w-[72px]">{s.label}</th>
          ))}
          <th className="px-1.5 py-1 border-r border-stone-200" />
          <th className="px-1.5 py-1 border-r border-stone-200 bg-amber-50/50 text-amber-900 font-bold">Obt / Max</th>
          <th className="px-1.5 py-1 border-r border-stone-300 bg-amber-50/50 text-amber-900 font-bold">% (Grade)</th>
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[65px]">Present</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[65px]">Total</th>
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-200" />
          <th className="border-r border-stone-200" />
          <th className="border-r border-stone-200" />
          <th className="border-r border-stone-200" />
          <th className="border-r border-stone-200" />
          <th className="border-r border-stone-300" />
        </tr>
      </thead>

      <tbody className="divide-y divide-stone-200">
        {students.length === 0 ? (
          <tr>
            <td colSpan={33} className="px-6 py-12 text-center text-stone-500 font-medium">
              No students found for the selected Class &amp; Session.
            </td>
          </tr>
        ) : (
          students.map((st) => {
            const row = gridData[st.srNumber] || {};
            return (
              <React.Fragment key={st.srNumber}>
                {termsToDisplay.map((termKey, tIdx) => {
                  let rowTotal = 0;
                  let totalMax = 0;
                  let subjectsCounted = 0;
                  FORMAT_A_SUBJECTS.forEach((sub) => {
                    const mObj = row.marks?.[`${sub.key}__${termKey}`];
                    const evalRes = evaluateMarkForAggregate(mObj?.total, mObj?.grade, termMax);
                    if (evalRes.counted) {
                      rowTotal += evalRes.obtained;
                      totalMax += evalRes.max;
                      subjectsCounted += 1;
                    }
                  });

                  const pct = totalMax > 0 ? ((rowTotal / totalMax) * 100).toFixed(1) : "—";
                  const rowGrade = pct !== "—" ? convertScoreOrGradeToLetterGrade(parseFloat(pct)) : "—";

                  return (
                    <tr
                      key={`${st.srNumber}_${termKey}`}
                      className={`${
                        tIdx === termsToDisplay.length - 1 ? "border-b-2 border-stone-400" : "border-b border-stone-200"
                      } hover:bg-blue-50/30 transition-colors`}
                    >
                      {tIdx === 0 && (
                        <>
                          <td rowSpan={termsToDisplay.length} className="sticky left-0 bg-white z-10 px-3 py-1.5 font-mono font-bold text-stone-900 border-r border-stone-300 text-center align-middle">
                            {st.srNumber}
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[70px] bg-white z-10 px-1.5 py-1 border-r border-stone-300 text-center align-middle">
                            <input
                              type="text"
                              value={row.rollNumber || ""}
                              onChange={(e) => onCellChange(st.srNumber, "rollNumber", e.target.value)}
                              className="w-full text-center text-xs font-mono font-semibold py-0.5 bg-transparent border-0 focus:ring-1 focus:ring-[#0f2e60] rounded"
                              placeholder="—"
                            />
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[130px] bg-white z-10 px-3 py-1.5 font-semibold text-stone-900 border-r-2 border-stone-400 truncate max-w-[170px] align-middle">
                            {row.fullName || st.fullName}
                          </td>
                        </>
                      )}

                      <td className="p-1.5 border-r border-stone-300 font-bold text-stone-700 bg-stone-50/80 text-center">
                        <span className="text-[10px] px-1.5 py-0.5 bg-white rounded border border-stone-300 font-mono">
                          {termKey}
                        </span>
                      </td>

                      {FORMAT_A_SUBJECTS.map((sub) => (
                        <td key={sub.key} className="p-1 border-r border-stone-200">
                          <GridInput
                            value={row.marks?.[`${sub.key}__${termKey}`]?.total ?? ""}
                            max={termMax}
                            allowLetterGrades
                            onChange={(v) => onCellChange(st.srNumber, `marks.${sub.key}__${termKey}.total`, v)}
                          />
                        </td>
                      ))}

                      <td className="p-1 border-r border-stone-200">
                        <GridInput
                          value={row.marks?.[`Quality of Home Work__${termKey}`]?.total ?? ""}
                          allowLetterGrades
                          onChange={(v) => onCellChange(st.srNumber, `marks.Quality of Home Work__${termKey}.total`, v)}
                          placeholder="A+"
                        />
                      </td>

                      <td className="p-1.5 border-r border-stone-200 text-center font-mono font-bold text-stone-900 bg-amber-50/40">
                        {subjectsCounted > 0 ? (
                          <div className="flex flex-col items-center">
                            <span>{rowTotal}</span>
                            <span className="text-[9.5px] text-stone-400 font-normal">/ {totalMax}</span>
                          </div>
                        ) : "—"}
                      </td>

                      <td className="p-1.5 border-r border-stone-300 text-center font-mono font-bold text-[#0f2e60] bg-amber-50/40">
                        {pct !== "—" ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span>{pct}%</span>
                            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">{rowGrade}</span>
                          </div>
                        ) : "—"}
                      </td>

                      {tIdx === 0 && (
                        <SharedStudentMetaCells
                          srNumber={st.srNumber}
                          row={row}
                          rowSpan={termsToDisplay.length}
                          onCellChange={onCellChange}
                        />
                      )}
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })
        )}
      </tbody>
    </table>
  );
}

// -------------------------------------------------------------
// FORMAT B GRID (Classes III to V — Aligned English & Hindi Lit/Lang)
// -------------------------------------------------------------
function FormatBGridTable({
  students,
  gridData,
  selectedTerm,
  maxMarksConfig,
  onCellChange,
}: {
  students: RawStudentData[];
  gridData: Record<string, any>;
  selectedTerm: string;
  maxMarksConfig: MaxMarksConfig;
  onCellChange: (srNumber: string, path: string, val: any) => void;
}) {
  const termsToDisplay =
    selectedTerm === "All Terms (Consolidated)"
      ? ["Unit Test 1", "Half Yearly", "Unit Test 2", "Annual"]
      : [selectedTerm];

  return (
    <table className="w-full text-left text-xs border-collapse font-sans min-w-[2350px]">
      <thead className="sticky top-0 bg-stone-100 z-20 shadow-[0_1px_0_0_#d6d3d1]">
        <tr className="border-b border-stone-300 text-stone-700 font-bold uppercase text-[11px] text-center">
          <th className="sticky left-0 bg-stone-100 z-30 px-3 py-2.5 border-r border-stone-300 min-w-[70px]">S.R. No.</th>
          <th className="sticky left-[70px] bg-stone-100 z-30 px-2 py-2.5 border-r border-stone-300 min-w-[60px]">Roll No</th>
          <th className="sticky left-[130px] bg-stone-100 z-30 px-4 py-2.5 border-r-2 border-stone-400 min-w-[170px] text-left">Student Name</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[100px] bg-blue-50 text-blue-950">Terms</th>
          {FORMAT_B_SUBJECTS.map((s) => (
            <th key={s.key} className="px-2 py-2.5 border-r border-stone-300 min-w-[82px]">
              ({s.num}) {s.label}
            </th>
          ))}
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[90px] bg-amber-50/70 text-amber-950 font-black">Total / Max</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[85px] bg-amber-50/70 text-amber-950 font-black">% &amp; Grade</th>
          <th colSpan={2} className="px-2 py-2.5 border-r border-stone-300 min-w-[120px] bg-stone-50">Attendance</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[100px] bg-stone-50">Status</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[80px] bg-rose-50/60 text-rose-950">Blood Grp</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">Ht (cm)</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">Wt (kg)</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[85px] bg-rose-50/60 text-rose-950">Dist (km)</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">Father Qual</th>
          <th className="px-2 py-2.5 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">Mother Qual</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-stone-300">
        {students.length === 0 ? (
          <tr>
            <td colSpan={30} className="px-6 py-12 text-center text-stone-500 font-medium">
              No students found for the selected Class &amp; Session.
            </td>
          </tr>
        ) : (
          students.map((st) => {
            const row = gridData[st.srNumber] || {};
            return (
              <React.Fragment key={st.srNumber}>
                {termsToDisplay.map((term, tIdx) => {
                  const currentMax = getTermMaxMarks(term, maxMarksConfig, "B");
                  let total = 0;
                  let totalPossibleMax = 0;
                  let counted = 0;

                  FORMAT_B_SUBJECTS.forEach((subj) => {
                    const mObj = row.marks?.[`${subj.key}__${term}`];
                    const evalRes = evaluateMarkForAggregate(mObj?.total, mObj?.grade, currentMax);
                    if (evalRes.counted) {
                      total += evalRes.obtained;
                      totalPossibleMax += evalRes.max;
                      counted += 1;
                    }
                  });

                  const percentage = totalPossibleMax > 0 ? ((total / totalPossibleMax) * 100).toFixed(1) : "—";
                  const grade = percentage !== "—" ? calculateGradeFromPercentage(parseFloat(percentage)) : "—";

                  return (
                    <tr
                      key={`${st.srNumber}_${term}`}
                      className={`${
                        tIdx === termsToDisplay.length - 1 ? "border-b-2 border-stone-400" : "border-b border-stone-200"
                      } hover:bg-blue-50/30 transition-colors`}
                    >
                      {tIdx === 0 && (
                        <>
                          <td rowSpan={termsToDisplay.length} className="sticky left-0 bg-white z-10 px-3 py-2 font-mono font-bold text-stone-900 border-r border-stone-300 text-center align-middle">
                            {st.srNumber}
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[70px] bg-white z-10 px-1.5 py-2 border-r border-stone-300 text-center align-middle">
                            <input
                              type="text"
                              value={row.rollNumber || ""}
                              onChange={(e) => onCellChange(st.srNumber, "rollNumber", e.target.value)}
                              className="w-full text-center text-xs font-mono font-semibold py-0.5 bg-transparent border-0 focus:ring-1 focus:ring-[#0f2e60] rounded"
                              placeholder="—"
                            />
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[130px] bg-white z-10 px-3 py-2 font-semibold text-stone-900 border-r-2 border-stone-400 truncate max-w-[170px] align-middle">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate">{row.fullName || st.fullName}</span>
                              {row.rank ? (
                                <span className="text-[9px] font-mono font-black px-1 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                  #{row.rank}
                                </span>
                              ) : null}
                            </div>
                          </td>
                        </>
                      )}

                      <td className="p-1.5 border-r border-stone-300 font-bold text-stone-700 bg-stone-50/80 text-center">
                        <span className="text-[10px] px-1.5 py-0.5 bg-white rounded border border-stone-300 font-mono">
                          {term}
                        </span>
                      </td>

                      {FORMAT_B_SUBJECTS.map((s) => (
                        <td key={s.key} className="p-1 border-r border-stone-200">
                          <GridInput
                            value={row.marks?.[`${s.key}__${term}`]?.total ?? ""}
                            max={currentMax}
                            onChange={(v) => onCellChange(st.srNumber, `marks.${s.key}__${term}.total`, v)}
                            placeholder="—"
                          />
                        </td>
                      ))}

                      <td className="p-1.5 border-r border-stone-200 text-center font-mono font-bold text-stone-900 bg-amber-50/40">
                        {counted > 0 ? (
                          <div className="flex flex-col items-center">
                            <span>{total}</span>
                            <span className="text-[9.5px] text-stone-400 font-normal">/ {totalPossibleMax}</span>
                          </div>
                        ) : "—"}
                      </td>

                      <td className="p-1.5 border-r border-stone-300 text-center font-mono font-bold text-[#0f2e60] bg-amber-50/40">
                        {percentage !== "—" ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span>{percentage}%</span>
                            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">{grade}</span>
                          </div>
                        ) : "—"}
                      </td>

                      {tIdx === 0 && (
                        <SharedStudentMetaCells
                          srNumber={st.srNumber}
                          row={row}
                          rowSpan={termsToDisplay.length}
                          onCellChange={onCellChange}
                        />
                      )}
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })
        )}
      </tbody>
    </table>
  );
}

// -------------------------------------------------------------
// FORMAT C GRID (Classes VI to XII — Aligned English/Hindi Lit/Lang + Maths I/II + PCB)
// -------------------------------------------------------------
function FormatCGridTable({
  students,
  gridData,
  selectedTerm,
  maxMarksConfig,
  onCellChange,
}: {
  students: RawStudentData[];
  gridData: Record<string, any>;
  selectedTerm: string;
  maxMarksConfig: MaxMarksConfig;
  onCellChange: (srNumber: string, path: string, val: any) => void;
}) {
  const termsToDisplay =
    selectedTerm === "All Terms (Consolidated)"
      ? ["Unit Test 1", "Half Yearly", "Unit Test 2", "Annual"]
      : [selectedTerm];

  return (
    <table className="w-full text-left text-xs border-collapse font-sans min-w-[2650px]">
      <thead className="sticky top-0 bg-stone-100 z-20 shadow-[0_1px_0_0_#d6d3d1]">
        <tr className="border-b border-stone-300 text-stone-700 font-bold uppercase text-[11px] text-center">
          <th className="sticky left-0 bg-stone-100 z-30 px-3 py-2 border-r border-stone-300 min-w-[70px]">S.R. No.</th>
          <th className="sticky left-[70px] bg-stone-100 z-30 px-2 py-2 border-r border-stone-300 min-w-[60px]">Roll No</th>
          <th className="sticky left-[130px] bg-stone-100 z-30 px-4 py-2 border-r-2 border-stone-400 min-w-[170px] text-left">Student Name</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[100px] bg-blue-50 text-blue-950">Terms</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 bg-blue-50/60 text-blue-950">(1) English</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 bg-amber-50/60 text-amber-950">(2) Hindi</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 bg-emerald-50/60 text-emerald-950">(3) Maths</th>
          <th colSpan={3} className="px-2 py-2 border-r border-stone-300 bg-teal-50/60 text-teal-950">(4) Science</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px]">(5) Hist</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px]">(6) Geog</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px]">(7) Com</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px]">(8) G.K</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px]">(9) Sanskrit</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px]">(10) Art</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px]">(11) P.T.</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[90px] bg-amber-50/70 text-amber-950 font-black">Total / Max</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[85px] bg-amber-50/70 text-amber-950 font-black">% &amp; Grade</th>
          <th colSpan={2} className="px-2 py-2 border-r border-stone-300 min-w-[120px] bg-stone-50">Attendance</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[100px] bg-stone-50">Status</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[80px] bg-rose-50/60 text-rose-950">Blood Grp</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">Ht (cm)</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[75px] bg-rose-50/60 text-rose-950">Wt (kg)</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[85px] bg-rose-50/60 text-rose-950">Dist (km)</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">Father Qual</th>
          <th className="px-2 py-2 border-r border-stone-300 min-w-[120px] bg-indigo-50/60 text-indigo-950">Mother Qual</th>
        </tr>

        <tr className="border-b border-stone-300 text-stone-600 font-semibold text-[10px] text-center bg-stone-50">
          <th className="sticky left-0 bg-stone-100 z-30 border-r border-stone-300" />
          <th className="sticky left-[70px] bg-stone-100 z-30 border-r border-stone-300" />
          <th className="sticky left-[130px] bg-stone-100 z-30 border-r-2 border-stone-400" />
          <th className="border-r border-stone-300" />
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[72px]">Lit.</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[72px]">Lang.</th>
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[72px]">Lit.</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[72px]">Lang.</th>
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[70px]">I</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[70px]">II</th>
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[70px]">Physics</th>
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[70px]">Chemistry</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[70px]">Biology</th>
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="px-1.5 py-1 border-r border-stone-200 min-w-[60px]">Present</th>
          <th className="px-1.5 py-1 border-r border-stone-300 min-w-[60px]">Total</th>
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
          <th className="border-r border-stone-300" />
        </tr>
      </thead>

      <tbody className="divide-y divide-stone-300">
        {students.length === 0 ? (
          <tr>
            <td colSpan={33} className="px-6 py-12 text-center text-stone-500 font-medium">
              No students found for the selected Class &amp; Session.
            </td>
          </tr>
        ) : (
          students.map((st) => {
            const row = gridData[st.srNumber] || {};
            return (
              <React.Fragment key={st.srNumber}>
                {termsToDisplay.map((term, tIdx) => {
                  const currentMax = getTermMaxMarks(term, maxMarksConfig, "C");
                  let total = 0;
                  let totalPossibleMax = 0;
                  let counted = 0;

                  FORMAT_C_SUBJECTS.forEach((sub) => {
                    const mObj = row.marks?.[`${sub.key}__${term}`];
                    const cellMax = getFormatCSubjectMax(sub.key, currentMax);
                    const evalRes = evaluateMarkForAggregate(mObj?.total, mObj?.grade, cellMax);
                    if (evalRes.counted) {
                      total += evalRes.obtained;
                      totalPossibleMax += evalRes.max;
                      counted += 1;
                    }
                  });

                  const percentage = totalPossibleMax > 0 ? ((total / totalPossibleMax) * 100).toFixed(1) : "—";
                  const grade = percentage !== "—" ? calculateGradeFromPercentage(parseFloat(percentage)) : "—";

                  return (
                    <tr
                      key={`${st.srNumber}_${term}`}
                      className={`${
                        tIdx === termsToDisplay.length - 1 ? "border-b-2 border-stone-400" : "border-b border-stone-200"
                      } hover:bg-blue-50/30 transition-colors`}
                    >
                      {tIdx === 0 && (
                        <>
                          <td rowSpan={termsToDisplay.length} className="sticky left-0 bg-white z-10 px-3 py-2 font-mono font-bold text-stone-900 border-r border-stone-300 text-center align-middle">
                            {st.srNumber}
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[70px] bg-white z-10 px-1.5 py-2 border-r border-stone-300 text-center align-middle">
                            <input
                              type="text"
                              value={row.rollNumber || ""}
                              onChange={(e) => onCellChange(st.srNumber, "rollNumber", e.target.value)}
                              className="w-full text-center text-xs font-mono font-semibold py-0.5 bg-transparent border-0 focus:ring-1 focus:ring-[#0f2e60] rounded"
                              placeholder="—"
                            />
                          </td>
                          <td rowSpan={termsToDisplay.length} className="sticky left-[130px] bg-white z-10 px-3 py-2 font-semibold text-stone-900 border-r-2 border-stone-400 truncate max-w-[170px] align-middle">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate">{row.fullName || st.fullName}</span>
                              {row.rank ? (
                                <span className="text-[9px] font-mono font-black px-1 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                  #{row.rank}
                                </span>
                              ) : null}
                            </div>
                          </td>
                        </>
                      )}

                      <td className="p-1.5 border-r border-stone-300 font-bold text-stone-700 bg-stone-50/80 text-center">
                        <span className="text-[10px] px-1.5 py-0.5 bg-white rounded border border-stone-300 font-mono">
                          {term}
                        </span>
                      </td>

                      {FORMAT_C_SUBJECTS.map((sub) => {
                        const cellMax = getFormatCSubjectMax(sub.key, currentMax);
                        return (
                          <td key={sub.key} className="p-1 border-r border-stone-200">
                            <GridInput
                              value={row.marks?.[`${sub.key}__${term}`]?.total ?? ""}
                              max={cellMax}
                              onChange={(v) => onCellChange(st.srNumber, `marks.${sub.key}__${term}.total`, v)}
                              placeholder="—"
                            />
                          </td>
                        );
                      })}

                      <td className="p-1.5 border-r border-stone-200 text-center font-mono font-bold text-stone-900 bg-amber-50/40">
                        {counted > 0 ? (
                          <div className="flex flex-col items-center">
                            <span>{total}</span>
                            <span className="text-[9.5px] text-stone-400 font-normal">/ {totalPossibleMax}</span>
                          </div>
                        ) : "—"}
                      </td>

                      <td className="p-1.5 border-r border-stone-300 text-center font-mono font-bold text-[#0f2e60] bg-amber-50/40">
                        {percentage !== "—" ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span>{percentage}%</span>
                            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">{grade}</span>
                          </div>
                        ) : "—"}
                      </td>

                      {tIdx === 0 && (
                        <SharedStudentMetaCells
                          srNumber={st.srNumber}
                          row={row}
                          rowSpan={termsToDisplay.length}
                          onCellChange={onCellChange}
                        />
                      )}
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })
        )}
      </tbody>
    </table>
  );
}

// -------------------------------------------------------------
// Shared Attendance, Result Status, Physical Stats & Parent Quals
// -------------------------------------------------------------
function SharedStudentMetaCells({
  srNumber,
  row,
  rowSpan,
  onCellChange,
}: {
  srNumber: string;
  row: any;
  rowSpan: number;
  onCellChange: (srNumber: string, path: string, val: any) => void;
}) {
  return (
    <>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <input
          type="number"
          value={row.attendancePresent ?? ""}
          onChange={(e) => onCellChange(srNumber, "attendancePresent", e.target.value)}
          className="w-full text-center text-xs font-mono font-bold py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="—"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-300 align-middle">
        <input
          type="number"
          value={row.attendanceTotal ?? ""}
          onChange={(e) => onCellChange(srNumber, "attendanceTotal", e.target.value)}
          className="w-full text-center text-xs font-mono text-stone-500 py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="200"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-300 align-middle">
        <select
          value={row.resultStatus || "ENROLLED"}
          onChange={(e) => onCellChange(srNumber, "resultStatus", e.target.value)}
          className="w-full text-center text-[11px] font-bold py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60] bg-white"
        >
          <option value="ENROLLED">Enrolled</option>
          <option value="PROMOTED">Promoted</option>
          <option value="DETAINED">Detained</option>
          <option value="PASSED_OUT">Passed Out</option>
          {row.resultStatus &&
            !["ENROLLED", "PROMOTED", "DETAINED", "PASSED_OUT"].includes(row.resultStatus) && (
              <option value={row.resultStatus}>{row.resultStatus}</option>
            )}
        </select>
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <select
          value={row.bloodGroup || ""}
          onChange={(e) => onCellChange(srNumber, "bloodGroup", e.target.value)}
          className="w-full text-center text-xs font-semibold py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60] bg-white"
        >
          <option value="">—</option>
          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bg) => (
            <option key={bg} value={bg}>
              {bg}
            </option>
          ))}
        </select>
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <input
          type="text"
          value={row.height || ""}
          onChange={(e) => onCellChange(srNumber, "height", e.target.value)}
          className="w-full text-center text-xs font-mono py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="—"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <input
          type="text"
          value={row.weight || ""}
          onChange={(e) => onCellChange(srNumber, "weight", e.target.value)}
          className="w-full text-center text-xs font-mono py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="—"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <input
          type="number"
          step="0.1"
          value={row.distanceFromSchool ?? ""}
          onChange={(e) => onCellChange(srNumber, "distanceFromSchool", e.target.value)}
          className="w-full text-center text-xs font-mono py-0.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="—"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-200 align-middle">
        <input
          type="text"
          value={row.fatherQualification || ""}
          onChange={(e) => onCellChange(srNumber, "fatherQualification", e.target.value)}
          className="w-full text-xs py-0.5 px-1.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="Qualification"
        />
      </td>
      <td rowSpan={rowSpan} className="p-1 border-r border-stone-300 align-middle">
        <input
          type="text"
          value={row.motherQualification || ""}
          onChange={(e) => onCellChange(srNumber, "motherQualification", e.target.value)}
          className="w-full text-xs py-0.5 px-1.5 border border-stone-200 rounded focus:ring-1 focus:ring-[#0f2e60]"
          placeholder="Qualification"
        />
      </td>
    </>
  );
}

// -------------------------------------------------------------
// Excel-like input helper supporting numeric scores, AB/ML & Format A letter grades
// -------------------------------------------------------------
function GridInput({
  value,
  onChange,
  max,
  allowLetterGrades = false,
  placeholder = "—",
}: {
  value: string | number;
  onChange: (val: string) => void;
  max?: number;
  allowLetterGrades?: boolean;
  placeholder?: string;
}) {
  const strVal = value !== undefined && value !== null ? String(value).trim().toUpperCase() : "";
  const isCode = VALID_ATTENDANCE_CODES.has(strVal) || (allowLetterGrades && VALID_LETTER_GRADES.has(strVal));
  const num = !isCode && strVal !== "" ? parseFloat(strVal) : NaN;
  const isNegative = !isNaN(num) && num < 0;
  const isOverMax = max !== undefined && !isNaN(num) && num > max;
  const isAbsent = strVal === "AB" || strVal === "ABSENT";
  const isInvalid = isNegative || isOverMax;

  return (
    <div className="relative">
      <input
        type="text"
        value={value}
        onChange={(e) => {
          const val = e.target.value;
          if (val.includes("-")) return;
          onChange(val);
        }}
        title={
          isNegative
            ? "Marks cannot be negative"
            : isOverMax
            ? `Marks cannot exceed max marks (${max})`
            : isAbsent
            ? "Absent (counts as 0 out of max marks in denominator)"
            : undefined
        }
        className={`w-full text-center text-xs font-mono py-1 px-1 border rounded transition-colors focus:outline-none ${
          isInvalid
            ? "border-red-500 bg-red-50 text-red-800 font-bold ring-1 ring-red-400"
            : isAbsent
            ? "border-amber-400 bg-amber-50 text-amber-800 font-bold"
            : "border-stone-200 bg-white hover:border-stone-400 focus:border-[#0f2e60] focus:ring-1 focus:ring-[#0f2e60]"
        }`}
        placeholder={placeholder}
      />
    </div>
  );
}
