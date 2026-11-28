import React from "react";
import Link from "next/link";
import prisma from "@/lib/prisma";
import { PrePrimaryReportCardClient } from "@/components/documents/PrePrimaryReportCardClient";
import {
  type PrePrimaryReportCardData,
  PRE_PRIMARY_CURRICULUM,
  makePrePrimaryKey,
  formatStars,
} from "@/components/documents/PrePrimaryReportCard";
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
} from "@/lib/classHierarchy";
import { getActiveSessionYear } from "@/lib/schoolSettings";
import { formatStudentFullName } from "@/lib/studentName";
import { formatDualValue } from "@/lib/dualGrade";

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

export default async function PrePrimaryReportCardPage({ params, searchParams }: PageProps) {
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
  const className = selectedSession?.className || student.currentClass || latestSession?.className || student.admissionClass || "Nursery - PP3";
  const section = latestSession?.section ? ` - ${latestSession.section}` : "";
  const classAndSection = `${className}${section}`.trim();
  const sessionYear = latestSession?.sessionYear || student.admissionSession || activeSessionYear;

  // Build collision-free namespaced Assessment Map ("<Category> :: <SubMetric>")
  const assessments: Record<
    string,
    { term1?: string; term2?: string; term3?: string; term4?: string }
  > = {};

  PRE_PRIMARY_CURRICULUM.forEach((group) => {
    group.items.forEach((item) => {
      assessments[makePrePrimaryKey(group.category, item)] = {};
    });
  });

  // Helper to resolve register Mark subjectName -> collision-free namespaced Pre-Primary key (+ optional dual half)
  const resolvePrePrimaryMarkTarget = (
    name: string
  ): { key: string; half?: "left" | "right" } | null => {
    const n = name.trim().toLowerCase();

    if (n.includes("english")) {
      const hasRead = n.includes("reading");
      const hasRecit = n.includes("recitation");
      if (hasRead && hasRecit) return { key: makePrePrimaryKey("English", "Reading / Recitation") };
      if (hasRead) return { key: makePrePrimaryKey("English", "Reading / Recitation"), half: "left" };
      if (hasRecit) return { key: makePrePrimaryKey("English", "Reading / Recitation"), half: "right" };

      const hasWrite = n.includes("writing");
      const hasDict = n.includes("dictation");
      if (hasWrite && hasDict) return { key: makePrePrimaryKey("English", "Writing / Dictation") };
      if (hasWrite) return { key: makePrePrimaryKey("English", "Writing / Dictation"), half: "left" };
      if (hasDict) return { key: makePrePrimaryKey("English", "Writing / Dictation"), half: "right" };

      const hasWrittenOrLit = n.includes("literature") || n.includes("written");
      const hasActOrLang = n.includes("language") || n.includes("activity");
      if (hasWrittenOrLit && hasActOrLang) return { key: makePrePrimaryKey("English", "Written / Activity") };
      if (hasWrittenOrLit) return { key: makePrePrimaryKey("English", "Written / Activity"), half: "left" };
      if (hasActOrLang) return { key: makePrePrimaryKey("English", "Written / Activity"), half: "right" };
    }

    if (n.includes("hindi")) {
      const hasRead = n.includes("reading");
      const hasRecit = n.includes("recitation");
      if (hasRead && hasRecit) return { key: makePrePrimaryKey("Hindi", "Reading / Recitation") };
      if (hasRead) return { key: makePrePrimaryKey("Hindi", "Reading / Recitation"), half: "left" };
      if (hasRecit) return { key: makePrePrimaryKey("Hindi", "Reading / Recitation"), half: "right" };

      const hasWrite = n.includes("writing");
      const hasDict = n.includes("dictation");
      if (hasWrite && hasDict) return { key: makePrePrimaryKey("Hindi", "Writing / Dictation") };
      if (hasWrite) return { key: makePrePrimaryKey("Hindi", "Writing / Dictation"), half: "left" };
      if (hasDict) return { key: makePrePrimaryKey("Hindi", "Writing / Dictation"), half: "right" };

      const hasWrittenOrLit = n.includes("literature") || n.includes("written");
      const hasActOrLang = n.includes("language") || n.includes("activity");
      if (hasWrittenOrLit && hasActOrLang) return { key: makePrePrimaryKey("Hindi", "Written / Activity") };
      if (hasWrittenOrLit) return { key: makePrePrimaryKey("Hindi", "Written / Activity"), half: "left" };
      if (hasActOrLang) return { key: makePrePrimaryKey("Hindi", "Written / Activity"), half: "right" };
    }

    if (n.includes("math")) {
      if (n.includes("logic") || n.includes("calc") || n.includes("numerical")) {
        return { key: makePrePrimaryKey("Maths", "Numerical Concept") };
      }
      if (n.includes("oral") || n.includes("activity")) return { key: makePrePrimaryKey("Maths", "Activity") };
      if (n.includes("written") || n.includes("mental")) return { key: makePrePrimaryKey("Maths", "Written") };
    }

    if (n.includes("environmental") || n.includes("evs") || n.includes("environment")) {
      if (n.includes("oral") || n.includes("conversation")) {
        return { key: makePrePrimaryKey("Environmental Learning", "Conversation Skill") };
      }
      if (n.includes("written") || n.includes("theme")) {
        return { key: makePrePrimaryKey("Environmental Learning", "Theme Knowledge") };
      }
      if (n.includes("activity")) return { key: makePrePrimaryKey("Environmental Learning", "Activity") };
    }

    if (n.includes("general") || n.includes("awareness") || n.includes("gk") || n.includes("g.k")) {
      return { key: makePrePrimaryKey("Environmental Learning", "General Awareness") };
    }

    const direct = Object.keys(assessments).find((k) => k.toLowerCase() === n);
    return direct ? { key: direct } : null;
  };

  // 1. Seed from Register Marks first (scoped strictly to latestSession, ordered updatedAt asc)
  // For dual rows with separate register components (e.g. Literature + Language), keep Left & Right independent!
  const dualMarkAccumulator: Record<
    string,
    Record<string, { left?: string; right?: string }>
  > = {};

  if (latestSession?.marks) {
    latestSession.marks.forEach((mark) => {
      const target = resolvePrePrimaryMarkTarget(mark.subjectName);
      if (!target) return;
      const termKey = normalizeTermKey(mark.examType);
      if (!termKey) return;

      const rawScore =
        mark.totalMarksObtained !== null && mark.totalMarksObtained !== undefined
          ? mark.totalMarksObtained
          : mark.writtenMarksObtained;
      const maxM = mark.totalMaxMarks || mark.writtenMaxMarks || 100;
      const starVal =
        rawScore !== null && rawScore !== undefined
          ? formatStars((rawScore / maxM) * 100)
          : formatStars(mark.grade);

      if (!starVal) return;

      if (target.half) {
        if (!dualMarkAccumulator[target.key]) dualMarkAccumulator[target.key] = {};
        if (!dualMarkAccumulator[target.key][termKey]) dualMarkAccumulator[target.key][termKey] = {};
        dualMarkAccumulator[target.key][termKey][target.half] = starVal;
      } else {
        assessments[target.key][termKey] = starVal;
      }
    });
  }

  Object.entries(dualMarkAccumulator).forEach(([targetKey, termMap]) => {
    Object.entries(termMap).forEach(([termKey, halves]) => {
      const combined = formatDualValue(halves.left, halves.right);
      if (combined) {
        assessments[targetKey][termKey as "term1" | "term2" | "term3" | "term4"] = combined;
      }
    });
  });

  // 2. Overlay SoftSkills ON TOP (scoped strictly to latestSession, ordered updatedAt asc so newest wins!)
  if (latestSession?.softSkills) {
    latestSession.softSkills.forEach((skill) => {
      const rawName = (skill.skillName || "").trim();
      if (!rawName) return;

      // Exact namespaced match first; fallback to unique item match for legacy pre-Phase-4 rows
      let targetKey = Object.keys(assessments).find(
        (k) => k.toLowerCase() === rawName.toLowerCase()
      );
      if (!targetKey) {
        const suffixMatches = Object.keys(assessments).filter((k) => {
          const itemPart = k.split(" :: ")[1]?.toLowerCase() || "";
          return itemPart === rawName.toLowerCase();
        });
        if (suffixMatches.length === 1) {
          targetKey = suffixMatches[0];
        } else if (suffixMatches.length > 1) {
          // Legacy un-namespaced key (only populate first if not already set)
          targetKey = suffixMatches[0];
        }
      }

      if (!targetKey) return;
      const termKey = normalizeTermKey(skill.term);
      if (termKey) {
        const starVal = formatStars(skill.grade);
        if (starVal) {
          assessments[targetKey][termKey] = starVal;
        }
      }
    });
  }

  // Attendance formulation (prefer persisted AcademicSession.attendanceAnnual string, then numeric meetings)
  const annualPresent = latestSession?.annualAttendance ?? latestSession?.totalMeetingsPresent ?? null;
  const annualTotal = latestSession?.annualTotalDays ?? latestSession?.totalMeetings ?? null;
  const attendancePercentage =
    annualPresent !== null && annualTotal !== null && annualTotal > 0
      ? Math.round((annualPresent / annualTotal) * 100)
      : null;

  const attendanceTotalDisplay =
    latestSession?.attendanceAnnual ||
    (annualPresent !== null && annualTotal !== null
      ? `${annualPresent} / ${annualTotal} Days (${attendancePercentage}%)`
      : "—");

  const decryptedAadhaar = student.aadharNumber ? decryptData(student.aadharNumber) : null;

  const traceCode = generateDeterministicTraceCode(
    {
      documentType: "REPORT_CARD_PRE_PRIMARY",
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
      actionType: "PRINT_REPORT_CARD_PRE_PRIMARY",
      studentSrNumber: student.srNumber,
      traceCode,
      details: JSON.stringify({
        documentTitle: "Pre-Primary Foundation Stage Evaluation Record",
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

  const reportCardData: PrePrimaryReportCardData = {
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
    attendance: {
      term1: "",
      term2: "",
      term3: "",
      term4: "",
      total: attendanceTotalDisplay,
    },
    teacherRemark: latestSession?.teacherRemark || "",
    resultStatus: latestSession?.resultStatus || "ENROLLED",
    promotedToClass: latestSession?.promotedToClass || "",
    passedAndPromotedToClass: latestSession?.promotedToClass || "",
    schoolReopenOn: "",
    traceCode,
    qrCodeDataUrl,
  };

  return <PrePrimaryReportCardClient student={reportCardData} />;
}
