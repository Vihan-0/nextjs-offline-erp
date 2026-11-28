import React from "react";
import Link from "next/link";
import prisma from "@/lib/prisma";
import { LowerPrimaryReportCardClient } from "@/components/documents/LowerPrimaryReportCardClient";
import { type LowerPrimaryReportCardData } from "@/components/documents/LowerPrimaryReportCard";
import { AlertCircle, ArrowLeft, PlusCircle } from "lucide-react";
import {
  generateDeterministicTraceCode,
  generateVerificationQRDataUrl,
} from "@/lib/document-security";
import { decryptData } from "@/lib/encryption";
import {
  areSessionsEqual,
  parseSessionStartYear,
  normalizeTermKey,
  convertToLowerPrimaryLegendGrade,
} from "@/lib/classHierarchy";
import { getActiveSessionYear } from "@/lib/schoolSettings";
import { formatStudentFullName } from "@/lib/studentName";
import {
  formatDualValue,
  formatLowerPrimaryGradeValue,
} from "@/lib/dualGrade";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ srNumber: string }>;
  searchParams: Promise<{ session?: string }>;
}

function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
}

export default async function LowerPrimaryReportCardPage({ params, searchParams }: PageProps) {
  const { srNumber } = await params;
  const decodedSrNumber = decodeURIComponent(srNumber).trim();
  const search = await searchParams;
  const sessionParam = search.session;

  const [activeSessionYear, student] = await Promise.all([
    getActiveSessionYear(),
    prisma.student.findFirst({
      where: {
        OR: [
          { srNumber: decodedSrNumber },
          { srNumber: decodedSrNumber.toUpperCase() },
          { srNumber: decodedSrNumber.toLowerCase() },
        ],
      },
      include: {
        parents: true,
        academicSessions: {
          orderBy: { createdAt: "desc" },
          include: {
            marks: { orderBy: { updatedAt: "asc" } },
            softSkills: { orderBy: { updatedAt: "asc" } },
          },
        },
      },
    }),
  ]);

  if (!student) {
    return (
      <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-2xl border border-stone-200 p-8 text-center shadow-lg space-y-4">
          <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-stone-900">Student Not Found</h1>
          <p className="text-sm text-stone-500">
            No record found for Scholar No.{" "}
            <span className="font-mono font-bold text-stone-800">&ldquo;{decodedSrNumber}&rdquo;</span>.
          </p>
          <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/directory" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-stone-700 bg-stone-100 hover:bg-stone-200 rounded-lg transition-colors">
              <ArrowLeft className="w-4 h-4" />
              Back to Directory
            </Link>
            <Link href="/admission" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors shadow-xs">
              <PlusCircle className="w-4 h-4" />
              New Admission
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const studentFullName = formatStudentFullName(student.firstName, student.middleName, student.lastName);

  const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
  const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
  const primaryParent = father || mother || student.parents[0];

  const fatherName = father ? `${father.firstName} ${father.lastName}`.trim() : "—";
  const motherName = mother ? `${mother.firstName} ${mother.lastName}`.trim() : "—";
  const contactNo = primaryParent?.phoneNumber || father?.phoneNumber || mother?.phoneNumber || "—";
  const address = student.currentAddress || primaryParent?.address || father?.address || mother?.address || "—";

  const sortedSessions = [...student.academicSessions].sort((a, b) => {
    const yA = parseSessionStartYear(a.sessionYear) ?? 0;
    const yB = parseSessionStartYear(b.sessionYear) ?? 0;
    if (yA !== yB) return yB - yA;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const selectedSession = sessionParam
    ? sortedSessions.find((s) => areSessionsEqual(s.sessionYear, sessionParam))
    : sortedSessions[0];

  const latestSession = selectedSession || sortedSessions[0];
  const className = selectedSession?.className || student.currentClass || latestSession?.className || student.admissionClass || "Class 1";
  const section = latestSession?.section ? ` - ${latestSession.section}` : "";
  const classAndSection = `${className}${section}`.trim();
  const sessionYear = latestSession?.sessionYear || student.admissionSession || activeSessionYear;

  const assessments: Record<
    string,
    { term1?: string; term2?: string; term3?: string; term4?: string }
  > = {};

  const LOWER_PRIMARY_SUBJECT_KEYS = [
    "English - Literature/Language",
    "English - Writing / Dictation",
    "English - Reading / Recitation",
    "Hindi - Literature/Language",
    "Hindi - Writing / Dictation",
    "Hindi - Reading / Recitation",
    "Mathematics - Logic and calculation",
    "Mathematics - Mental ability",
    "Mathematics - Oral",
    "Environmental Education - Written",
    "Environmental Education - Project / Oral",
    "General Awareness - Written",
    "General Awareness - Oral",
    "Computer - Theory/Practical",
    "Art & Craft - Sketching/coloring origami",
    "PT/Game",
    "Learning through Audio-Visual Aids",
    "Freehand Drawing Colouring",
    "Dance/Music",
    "Gross Motor Development",
    "Motor Development",
    "Freehand Co-ordination",
    "Courtesy and Politeness",
    "Friendliness",
    "Willingness to Learn",
    "Regularity Awareness of Personal Hygiene",
    "Eating Habits",
    "Confidence",
    "Independence",
    "Responsibility",
  ];

  LOWER_PRIMARY_SUBJECT_KEYS.forEach((key) => {
    assessments[key] = {};
  });

  const resolveLowerPrimaryMarkTarget = (
    name: string
  ): { key: string; half?: "left" | "right" } => {
    const n = name.trim().replace(/\n/g, " ").toLowerCase();

    if (n.includes("english")) {
      const hasWrite = n.includes("writing");
      const hasDict = n.includes("dictation");
      if (hasWrite && hasDict) return { key: "English - Writing / Dictation" };
      if (hasWrite) return { key: "English - Writing / Dictation", half: "left" };
      if (hasDict) return { key: "English - Writing / Dictation", half: "right" };

      const hasRead = n.includes("reading");
      const hasRecit = n.includes("recitation");
      if (hasRead && hasRecit) return { key: "English - Reading / Recitation" };
      if (hasRead) return { key: "English - Reading / Recitation", half: "left" };
      if (hasRecit) return { key: "English - Reading / Recitation", half: "right" };

      const hasLit = n.includes("literature") || n.includes("lit");
      const hasLang = n.includes("language") || n.includes("lang");
      if (hasLit && hasLang) return { key: "English - Literature/Language" };
      if (hasLit) return { key: "English - Literature/Language", half: "left" };
      if (hasLang) return { key: "English - Literature/Language", half: "right" };
    }
    if (n.includes("hindi")) {
      const hasWrite = n.includes("writing");
      const hasDict = n.includes("dictation");
      if (hasWrite && hasDict) return { key: "Hindi - Writing / Dictation" };
      if (hasWrite) return { key: "Hindi - Writing / Dictation", half: "left" };
      if (hasDict) return { key: "Hindi - Writing / Dictation", half: "right" };

      const hasRead = n.includes("reading");
      const hasRecit = n.includes("recitation");
      if (hasRead && hasRecit) return { key: "Hindi - Reading / Recitation" };
      if (hasRead) return { key: "Hindi - Reading / Recitation", half: "left" };
      if (hasRecit) return { key: "Hindi - Reading / Recitation", half: "right" };

      const hasLit = n.includes("literature") || n.includes("lit");
      const hasLang = n.includes("language") || n.includes("lang");
      if (hasLit && hasLang) return { key: "Hindi - Literature/Language" };
      if (hasLit) return { key: "Hindi - Literature/Language", half: "left" };
      if (hasLang) return { key: "Hindi - Literature/Language", half: "right" };
    }
    if (n.includes("math")) {
      if (n.includes("logic") || n.includes("calc")) return { key: "Mathematics - Logic and calculation" };
      if (n.includes("mental")) return { key: "Mathematics - Mental ability" };
      if (n.includes("oral")) return { key: "Mathematics - Oral" };
    }
    if (n.includes("environmental") || n.includes("evs") || n.includes("environment")) {
      const hasProj = n.includes("project");
      const hasOral = n.includes("oral");
      if (hasProj && hasOral) return { key: "Environmental Education - Project / Oral" };
      if (hasProj) return { key: "Environmental Education - Project / Oral", half: "left" };
      if (hasOral) return { key: "Environmental Education - Project / Oral", half: "right" };
      if (n.includes("written") || n.includes("wri")) return { key: "Environmental Education - Written" };
    }
    if (n.includes("general") || n.includes("awareness") || n.includes("gk") || n.includes("g.k")) {
      if (n.includes("oral")) return { key: "General Awareness - Oral" };
      if (n.includes("written") || n.includes("wri")) return { key: "General Awareness - Written" };
    }
    if (n.includes("computer")) {
      const hasTheory = n.includes("theory");
      const hasPrac = n.includes("practical");
      if (hasTheory && hasPrac) return { key: "Computer - Theory/Practical" };
      if (hasTheory) return { key: "Computer - Theory/Practical", half: "left" };
      if (hasPrac) return { key: "Computer - Theory/Practical", half: "right" };
      return { key: "Computer - Theory/Practical" };
    }
    if (n.includes("art") || n.includes("craft") || n.includes("origami")) {
      return { key: "Art & Craft - Sketching/coloring origami" };
    }
    if (n.includes("pt") || n.includes("game") || n.includes("p.t")) return { key: "PT/Game" };

    const match = Object.keys(assessments).find(
      (k) => k.toLowerCase() === n || k.toLowerCase().includes(n) || n.includes(k.toLowerCase())
    );
    return { key: match || name };
  };

  // 1. Seed from Register Marks FIRST:
  //    - For dual rows with separate register components (e.g. Literature + Language, Project + Oral),
  //      convert each component independently to its own Letter Grade and combine as "Left / Right".
  //    - For single rows, map numeric score or grade directly to 4-band Letter Grade.
  const dualMarkAccumulator: Record<
    string,
    Record<string, { left?: string; right?: string }>
  > = {};

  if (latestSession?.marks) {
    latestSession.marks.forEach((mark) => {
      const target = resolveLowerPrimaryMarkTarget(mark.subjectName);
      const termKey = normalizeTermKey(mark.examType);
      if (!termKey) return;

      const rawScore =
        mark.totalMarksObtained !== null && mark.totalMarksObtained !== undefined
          ? mark.totalMarksObtained
          : mark.writtenMarksObtained;
      const maxM = mark.totalMaxMarks || mark.writtenMaxMarks || 100;

      let computedGrade = "";
      if (rawScore !== null && rawScore !== undefined && !isNaN(rawScore)) {
        const pct = (rawScore / maxM) * 100;
        computedGrade = convertToLowerPrimaryLegendGrade(pct);
      } else if (mark.grade) {
        computedGrade = formatLowerPrimaryGradeValue(mark.grade);
      }

      if (!computedGrade) return;

      if (target.half) {
        if (!dualMarkAccumulator[target.key]) dualMarkAccumulator[target.key] = {};
        if (!dualMarkAccumulator[target.key][termKey]) dualMarkAccumulator[target.key][termKey] = {};
        dualMarkAccumulator[target.key][termKey][target.half] = computedGrade;
      } else {
        if (!assessments[target.key]) assessments[target.key] = {};
        assessments[target.key][termKey] = computedGrade;
      }
    });
  }

  Object.entries(dualMarkAccumulator).forEach(([targetKey, termMap]) => {
    if (!assessments[targetKey]) assessments[targetKey] = {};
    Object.entries(termMap).forEach(([termKey, halves]) => {
      const combined = formatDualValue(halves.left, halves.right);
      if (combined) {
        assessments[targetKey][termKey as "term1" | "term2" | "term3" | "term4"] = combined;
      }
    });
  });

  // 2. Overlay SoftSkill drawer overrides ON TOP (ordered updatedAt ASC) so manual dual-grade edits ALWAYS take precedence!
  if (latestSession?.softSkills) {
    latestSession.softSkills.forEach((skill) => {
      const cleanKey = resolveLowerPrimaryMarkTarget(skill.skillName).key;
      if (!assessments[cleanKey]) assessments[cleanKey] = {};
      const termKey = normalizeTermKey(skill.term);
      if (termKey && skill.grade) {
        assessments[cleanKey][termKey] = formatLowerPrimaryGradeValue(skill.grade);
      }
    });
  }

  const annualPresent = latestSession?.annualAttendance ?? latestSession?.totalMeetingsPresent ?? null;
  const annualTotal = latestSession?.annualTotalDays ?? latestSession?.totalMeetings ?? null;
  const attendancePercentage =
    annualPresent !== null && annualTotal !== null && annualTotal > 0
      ? Math.round((annualPresent / annualTotal) * 100)
      : null;

  const attendanceDisplay =
    latestSession?.attendanceAnnual ||
    (annualPresent !== null && annualTotal !== null
      ? `${annualPresent} / ${annualTotal} Days (${attendancePercentage}%)`
      : "—");

  const decryptedAadhaar = student.aadharNumber ? decryptData(student.aadharNumber) : null;

  const traceCode = generateDeterministicTraceCode(
    {
      documentType: "REPORT_CARD_LOWER_PRIMARY",
      srNumber: student.srNumber,
      studentName: studentFullName,
      dateOfBirth: student.dateOfBirth?.toISOString() || null,
      className: classAndSection,
      sessionYear,
      resultStatus: latestSession?.resultStatus || "ENROLLED",
      marksHash: JSON.stringify(assessments),
    },
    "RC"
  );

  const qrCodeDataUrl = await generateVerificationQRDataUrl(traceCode);

  await prisma.auditLog.upsert({
    where: { traceCode },
    update: {},
    create: {
      actionType: "PRINT_REPORT_CARD_LOWER_PRIMARY",
      studentSrNumber: student.srNumber,
      traceCode,
      details: JSON.stringify({
        documentTitle: "Lower Primary Evaluation & Holistic Progress Report (Classes I–II)",
        studentName: studentFullName,
        fatherName,
        motherName,
        className: classAndSection,
        sessionYear,
        assessments,
        resultStatus: latestSession?.resultStatus || "ENROLLED",
        promotedToClass: latestSession?.promotedToClass || "—",
        issuedAt: new Date().toISOString(),
      }),
    },
  });

  const reportCardData: LowerPrimaryReportCardData = {
    srNumber: student.srNumber,
    studentName: studentFullName,
    dateOfBirth: formatDate(student.dateOfBirth),
    fatherName,
    motherName,
    address,
    classAndSection,
    rawClassName: className,
    contactNo,
    branch: "MAIN BRANCH",
    aadhaarNo: decryptedAadhaar ? decryptedAadhaar.replace(/(\d{4})(?=\d)/g, "$1 ") : "—",
    sessionYear,
    assessments,
    attendance: attendanceDisplay,
    teacherRemark: latestSession?.teacherRemark || "",
    resultStatus: latestSession?.resultStatus || "ENROLLED",
    promotedToClass: latestSession?.promotedToClass || "",
    passedAndPromotedToClass: latestSession?.promotedToClass || "",
    schoolReopenOn: "",
    traceCode,
    qrCodeDataUrl,
  };

  return <LowerPrimaryReportCardClient student={reportCardData} />;
}
