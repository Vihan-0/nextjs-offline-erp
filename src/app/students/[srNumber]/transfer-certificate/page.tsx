import React from "react";
import Link from "next/link";
import prisma from "@/lib/prisma";
import { TransferCertificateClient } from "@/components/documents/TransferCertificateClient";
import {
  type TransferCertificateData,
  type TCAcademicRow,
  TC_BASE_CLASSES,
} from "@/components/documents/TransferCertificate";
import { decryptData } from "@/lib/encryption";
import { parseSessionStartYear } from "@/lib/classHierarchy";
import { formatStudentFullName } from "@/lib/studentName";
import {
  generateDeterministicTraceCode,
  generateVerificationQRDataUrl,
} from "@/lib/document-security";
import { getStudentPendingFeeSummary } from "@/actions/feeActions";
import { verifyDirectorSession } from "@/actions/auth";
import { AlertCircle, ArrowLeft, PlusCircle } from "lucide-react";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    srNumber: string;
  }>;
}

function formatDateFormatted(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

// Maps arbitrary database className strings to the 15 official TC class keys (Nur- through XII)
function mapClassNameToTCKey(rawClassName: string): string | null {
  if (!rawClassName) return null;
  const clean = rawClassName.trim().toUpperCase();

  if (clean.includes("NUR") || clean.includes("PP3") || clean.includes("PLAY")) return "Nur-";
  if (clean.includes("L.K.G") || clean.includes("LKG") || clean.includes("PP2") || clean.includes("LOWER"))
    return "LKG";
  if (clean.includes("U.K.G") || clean.includes("UKG") || clean.includes("PP1") || clean.includes("UPPER"))
    return "UKG";
  if (clean === "CLASS XII" || clean === "CLASS 12" || clean === "XII" || clean === "12" || clean === "12TH")
    return "XII";
  if (clean === "CLASS XI" || clean === "CLASS 11" || clean === "XI" || clean === "11" || clean === "11TH")
    return "XI";
  if (clean === "CLASS X" || clean === "CLASS 10" || clean === "X" || clean === "10" || clean === "10TH")
    return "X";
  if (clean === "CLASS IX" || clean === "CLASS 9" || clean === "IX" || clean === "9" || clean === "9TH")
    return "IX";
  if (clean === "CLASS VIII" || clean === "CLASS 8" || clean === "VIII" || clean === "8" || clean === "8TH")
    return "VIII";
  if (clean === "CLASS VII" || clean === "CLASS 7" || clean === "VII" || clean === "7" || clean === "7TH")
    return "VII";
  if (clean === "CLASS VI" || clean === "CLASS 6" || clean === "VI" || clean === "6" || clean === "6TH")
    return "VI";
  if (clean === "CLASS V" || clean === "CLASS 5" || clean === "V" || clean === "5" || clean === "5TH")
    return "V";
  if (clean === "CLASS IV" || clean === "CLASS 4" || clean === "IV" || clean === "4" || clean === "4TH")
    return "IV";
  if (clean === "CLASS III" || clean === "CLASS 3" || clean === "III" || clean === "3" || clean === "3RD")
    return "III";
  if (clean === "CLASS II" || clean === "CLASS 2" || clean === "II" || clean === "2" || clean === "2ND")
    return "II";
  if (clean === "CLASS I" || clean === "CLASS 1" || clean === "I" || clean === "1" || clean === "1ST")
    return "I";

  return null;
}

export default async function TransferCertificateServerPage({ params }: PageProps) {
  const { srNumber } = await params;
  const decodedSrNumber = decodeURIComponent(srNumber).trim();

  const [student, isDirector] = await Promise.all([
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
          orderBy: [{ sessionYear: "asc" }, { createdAt: "asc" }],
        },
        tcRecords: {
          orderBy: { createdAt: "desc" },
        },
      },
    }),
    verifyDirectorSession(),
  ]);

  if (!student) {
    return (
      <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-2xl border border-stone-200 p-8 text-center shadow-lg space-y-4">
          <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-stone-900">Student Record Not Found</h1>
          <p className="text-sm text-stone-500">
            No record exists for Scholar Register No.{" "}
            <span className="font-semibold text-stone-800 font-mono">
              &quot;{decodedSrNumber}&quot;
            </span>
            .
          </p>
          <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/directory"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-stone-700 bg-stone-100 hover:bg-stone-200 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Directory
            </Link>
            <Link
              href="/admission"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors shadow-xs"
            >
              <PlusCircle className="w-4 h-4" />
              New Admission
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Pull live pending fee dues from Fees Portal
  const pendingFeeSummary = await getStudentPendingFeeSummary(student.srNumber);

  // Prefer active ISSUED TC record; otherwise show latest CANCELLED if any
  const activeTcRecord = student.tcRecords.find((r) => r.status === "ISSUED") ?? null;
  const latestTcRecord = activeTcRecord ?? student.tcRecords[0] ?? null;
  const isTcIssued = student.recordStatus === "TC_ISSUED" || Boolean(activeTcRecord);

  // Extract Parents & Student Name
  const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
  const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
  const primaryParent = father || mother || student.parents[0];

  const studentFullName = formatStudentFullName(
    student.firstName,
    student.middleName,
    student.lastName
  );
  const fatherName = father
    ? `${father.firstName} ${father.lastName}`.trim()
    : primaryParent
    ? `${primaryParent.firstName} ${primaryParent.lastName}`.trim()
    : "—";
  const motherName = mother ? `${mother.firstName} ${mother.lastName}`.trim() : "—";

  // Sort academic sessions strictly chronologically
  const sessions = [...student.academicSessions].sort((a, b) => {
    const yA = parseSessionStartYear(a.sessionYear) ?? 0;
    const yB = parseSessionStartYear(b.sessionYear) ?? 0;
    if (yA !== yB) return yA - yB;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
  const latestSession = sessions[sessions.length - 1];

  const lastStudiedClass =
    activeTcRecord?.leavingClass ||
    student.currentClass ||
    latestSession?.className ||
    student.admissionClass ||
    "Class 1";
  const sessionYear = latestSession?.sessionYear || student.admissionSession || "2026-2027";

  const decryptedApaar = student.apaarId ? decryptData(student.apaarId) : "";

  // Group sessions by TC class key (preserving repeated/detained classes without overwriting!)
  const sessionsByKey = new Map<string, typeof sessions>();
  sessions.forEach((s) => {
    const tcKey = mapClassNameToTCKey(s.className);
    if (!tcKey) return;
    const list = sessionsByKey.get(tcKey) ?? [];
    list.push(s);
    sessionsByKey.set(tcKey, list);
  });

  const displayClasses = [...TC_BASE_CLASSES];
  if (sessionsByKey.has("XI") && !displayClasses.includes("XI")) displayClasses.push("XI");
  if (sessionsByKey.has("XII") && !displayClasses.includes("XII")) displayClasses.push("XII");

  const academicRows: TCAcademicRow[] = [];
  const academicHistory: Record<string, TCAcademicRow> = {};

  displayClasses.forEach((clsKey) => {
    const matched = sessionsByKey.get(clsKey);
    if (!matched || matched.length === 0) {
      const emptyRow: TCAcademicRow = {
        rowKey: clsKey,
        className: clsKey,
        dateOfAdmission: "",
        result: "",
        workAndConduct: "",
      };
      academicRows.push(emptyRow);
      academicHistory[clsKey] = emptyRow;
      return;
    }

    matched.forEach((sess, idx) => {
      const isEarliestOverall = sessions[0]?.id === sess.id;
      const isLatestOverall = latestSession?.id === sess.id;
      const rowLabel = matched.length > 1 ? `${clsKey} (${sess.sessionYear})` : clsKey;
      const dateStr = isEarliestOverall
        ? formatDateFormatted(student.admissionDate || sess.createdAt)
        : sess.sessionYear;

      const rowObj: TCAcademicRow = {
        rowKey: `${clsKey}-${sess.id}`,
        className: rowLabel,
        sessionYear: sess.sessionYear,
        dateOfAdmission: dateStr,
        result: sess.resultStatus || (isLatestOverall && activeTcRecord?.promotedTo ? activeTcRecord.promotedTo : "—"),
        workAndConduct: isLatestOverall && activeTcRecord?.conduct ? activeTcRecord.conduct : "—",
      };
      academicRows.push(rowObj);
      if (idx === matched.length - 1) {
        academicHistory[clsKey] = rowObj;
      }
    });
  });

  // UNIFIED TRACE CODE:
  // When an official TC record exists, bind its exact saved traceCode & tcNumber (identical to /verify & AuditLog!).
  // Only generate a draft deterministic trace code when viewing an un-issued draft preview.
  const traceCode = activeTcRecord
    ? activeTcRecord.traceCode
    : generateDeterministicTraceCode(
        {
          documentType: "TRANSFER_CERTIFICATE",
          srNumber: student.srNumber,
          studentName: studentFullName,
          dateOfBirth: student.dateOfBirth?.toISOString() || null,
          className: lastStudiedClass,
          sessionYear,
          resultStatus: latestSession?.resultStatus || "—",
        },
        "TCD"
      );

  const qrCodeDataUrl = await generateVerificationQRDataUrl(traceCode);

  const today = new Date();
  const serialNo = activeTcRecord ? activeTcRecord.tcNumber : "DRAFT (Auto-Assigned on Issuance)";
  const issueDateFormatted = activeTcRecord?.issueDate
    ? formatDateFormatted(activeTcRecord.issueDate)
    : formatDateFormatted(today);
  const dateOfRemovalFormatted = activeTcRecord?.leavingDate
    ? formatDateFormatted(activeTcRecord.leavingDate)
    : formatDateFormatted(today);

  // Derive previous TC submitted status truthfully from uploaded enclosure
  const previousTcStatus = student.transferCertificatePath ? "Submitted" : "Not Submitted";

  const tcData: TransferCertificateData = {
    serialNo,
    admissionNo: student.srNumber,
    penNo: student.penNumber || "—",
    apparId: decryptedApaar || "—",
    traceCode,
    qrCodeDataUrl,

    studentName: studentFullName,
    dateOfBirthFormatted: formatDateFormatted(student.dateOfBirth),
    religion: student.religion || "—",
    caste: student.category || "—",

    fatherName,
    motherName,

    lastInstitutionName: "TOWN HALL PUBLIC HIGH SCHOOL",
    tcSubmitted: previousTcStatus,
    sessionYear,

    academicHistory,
    academicRows,

    leavingClass: activeTcRecord?.leavingClass || lastStudiedClass,
    reasonForLeaving: activeTcRecord?.reasonForLeaving || undefined,
    conduct: activeTcRecord?.conduct || undefined,
    promotedTo: activeTcRecord?.promotedTo || undefined,
    feeDuesStatus:
      activeTcRecord?.feeDuesStatus ||
      (pendingFeeSummary.hasPendingDues
        ? pendingFeeSummary.feeDuesStatusLabel
        : "NIL (All Dues Cleared)"),
    remarks: activeTcRecord?.remarks || undefined,
    tcStatus: activeTcRecord
      ? "ISSUED"
      : latestTcRecord?.status === "CANCELLED"
      ? "CANCELLED"
      : "DRAFT",
    cancelReason: !activeTcRecord ? latestTcRecord?.cancelReason || undefined : undefined,

    dateOfRemoval: dateOfRemovalFormatted,
    issueDateFormatted,

    udiseCode: "09270916593",
    schoolName: "TOWN HALL PUBLIC HIGH SCHOOL",
    schoolAddressLine1: "Ramapuram , New Tilak Nagar Rakabganj",
    schoolAddressLine2: "Lucknow – 226004",
    schoolEmail: "thps1996@gmail.com",
    schoolMobile: "9235445596",
  };

  return (
    <TransferCertificateClient
      student={tcData}
      isTcIssued={Boolean(isTcIssued)}
      isDirector={isDirector}
      pendingFeeSummary={pendingFeeSummary}
      tcRecord={
        activeTcRecord
          ? {
              id: activeTcRecord.id,
              tcNumber: activeTcRecord.tcNumber,
              leavingClass: activeTcRecord.leavingClass,
              leavingDate: activeTcRecord.leavingDate.toISOString(),
              reasonForLeaving: activeTcRecord.reasonForLeaving,
              conduct: activeTcRecord.conduct,
              promotedTo: activeTcRecord.promotedTo,
              feeDuesStatus: activeTcRecord.feeDuesStatus,
              remarks: activeTcRecord.remarks,
              issuedBy: activeTcRecord.issuedBy,
              status: activeTcRecord.status,
              receiptSignatureStatus: activeTcRecord.receiptSignatureStatus,
              scannedDocPath: activeTcRecord.scannedDocPath,
              traceCode: activeTcRecord.traceCode,
            }
          : null
      }
      lastStudiedClass={lastStudiedClass}
    />
  );
}
