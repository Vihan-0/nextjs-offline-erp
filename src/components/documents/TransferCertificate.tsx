import React from "react";

export interface TCAcademicRow {
  rowKey?: string;
  className: string; // "Nur-", "LKG", "UKG", "I", ..., "XII", or "IV (2025-26)"
  sessionYear?: string;
  dateOfAdmission?: string;
  result?: string;
  workAndConduct?: string;
}

export interface TransferCertificateData {
  // Identification
  serialNo?: string;
  admissionNo: string; // S.R. No
  penNo?: string;
  apparId?: string; // APAAR ID
  traceCode?: string;
  qrCodeDataUrl?: string;

  // Scholar Information
  studentName: string;
  dateOfBirthFormatted: string;
  religion?: string;
  caste?: string; // Category / Caste

  // Parent's Information
  fatherName: string;
  motherName: string;

  // Previous Institution & TC
  lastInstitutionName?: string;
  tcSubmitted?: "Submitted" | "Not Submitted" | "Submitt" | "Not Submitt" | boolean | string | null;
  sessionYear?: string;

  // Academic History Table (supports Classes Nur- through XII + repeated/detained rows)
  academicHistory?: Record<string, TCAcademicRow>;
  academicRows?: TCAcademicRow[];

  // Official TC Record Fields (bound when issued)
  leavingClass?: string;
  reasonForLeaving?: string;
  conduct?: string;
  promotedTo?: string;
  feeDuesStatus?: string;
  remarks?: string;
  tcStatus?: "ISSUED" | "CANCELLED" | "DRAFT";
  cancelReason?: string;

  // Discharge & Dates
  dateOfRemoval?: string; // Date of Removal
  issueDateFormatted?: string;

  // School Information
  udiseCode?: string;
  schoolName?: string;
  schoolAddressLine1?: string;
  schoolAddressLine2?: string;
  schoolEmail?: string;
  schoolMobile?: string;
}

interface TransferCertificateProps {
  data: TransferCertificateData;
  className?: string;
}

// 15 Official Classes (Nursery through Class XII)
export const TC_CLASSES = [
  "Nur-",
  "LKG",
  "UKG",
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
];

// Standard 13 base rows displayed even if blank; XI & XII shown when present
export const TC_BASE_CLASSES = TC_CLASSES.slice(0, 13);

export function TransferCertificate({
  data,
  className = "",
}: TransferCertificateProps) {
  const udiseCode = data.udiseCode || "09270916593";
  const schoolName = data.schoolName || "TOWN HALL PUBLIC HIGH SCHOOL";
  const addressLine1 =
    data.schoolAddressLine1 || "Ramapuram , New Tilak Nagar Rakabganj";
  const addressLine2 = data.schoolAddressLine2 || "Lucknow – 226004";
  const email = data.schoolEmail || "thps1996@gmail.com";
  const mobile = data.schoolMobile || "9235445596";

  const isSubmitted =
    data.tcSubmitted === "Submitted" ||
    data.tcSubmitted === "Submitt" ||
    data.tcSubmitted === true ||
    data.tcSubmitted === "true";

  const isNotSubmitted =
    data.tcSubmitted === "Not Submitted" ||
    data.tcSubmitted === "Not Submitt" ||
    data.tcSubmitted === false ||
    data.tcSubmitted === "false";

  const isCancelled = data.tcStatus === "CANCELLED";

  // Build ordered table rows: if explicit academicRows exist (preserving repeated/detained classes & XI/XII),
  // render them; otherwise fall back to academicHistory map over base 13 classes (+ XI/XII if populated).
  const tableRows: TCAcademicRow[] =
    data.academicRows && data.academicRows.length > 0
      ? data.academicRows
      : TC_CLASSES.filter((cls, idx) => {
          if (idx < 13) return true;
          const row = data.academicHistory?.[cls];
          return Boolean(row && (row.dateOfAdmission || row.result || row.workAndConduct));
        }).map((cls) => ({
          rowKey: cls,
          className: cls,
          ...(data.academicHistory?.[cls] || {}),
        }));

  const hasOfficialDetails = Boolean(
    data.leavingClass ||
      data.promotedTo ||
      data.feeDuesStatus ||
      data.conduct ||
      data.reasonForLeaving ||
      data.remarks
  );

  return (
    <div
      className={`transfer-certificate-root bg-white text-stone-950 mx-auto select-none print:m-0 print:p-0 ${className}`}
      style={{
        width: "210mm",
        minHeight: "297mm",
        padding: "9mm 13mm",
        boxSizing: "border-box",
        fontFamily: "'Calibri', 'Arial', 'Times New Roman', sans-serif",
        color: "#000000",
      }}
    >
      <div className="flex flex-col justify-between h-full space-y-2.5 relative text-[11px] leading-tight">
        {/* Cancelled Notice Banner */}
        {isCancelled && (
          <div className="border-2 border-red-700 bg-red-50 text-red-900 px-3 py-1.5 text-center text-[11px] font-black uppercase tracking-wider print:border-black print:text-black print:bg-transparent">
            REVOKED / CANCELLED TRANSFER CERTIFICATE
            {data.cancelReason ? ` — Reason: ${data.cancelReason}` : ""}
          </div>
        )}

        {/* ========================================================= */}
        {/* 1. TOP HEADER SECTION                                     */}
        {/* ========================================================= */}
        <div className="relative pb-1">
          <div className="flex items-start justify-between">
            <div className="w-16 h-16 relative shrink-0 pt-0.5">
              <img
                src="/thphslogo.jpeg"
                alt="Town Hall Public High School Logo"
                className="w-14 h-14 object-contain block rounded-full border border-stone-300 shadow-2xs"
              />
            </div>

            <div className="text-center flex-1 px-2">
              <h3 className="text-[13px] font-black tracking-wider uppercase">
                UDISE CODE – {udiseCode}
              </h3>
              <h1 className="text-[19px] font-black tracking-wide uppercase mt-0.5 leading-tight font-serif">
                {schoolName}
              </h1>
              <p className="text-[11px] font-semibold mt-0.5">{addressLine1}</p>
              <p className="text-[11px] font-semibold">{addressLine2}</p>
            </div>

            <div className="text-right text-[10.5px] font-semibold shrink-0 pt-1 leading-normal">
              <p>{email}</p>
              <p>Mobile - {mobile}</p>
            </div>
          </div>

          <div className="text-center mt-2">
            <h2 className="text-[17px] font-bold tracking-normal font-serif">
              Transfer Certificate
            </h2>
            <div className="mt-1 flex items-center justify-center gap-1.5 text-[11.5px]">
              <span className="font-bold">Serial No.</span>
              <span className="min-w-[170px] border-b border-dotted border-black inline-block font-mono font-bold text-stone-900 text-center px-2">
                {data.serialNo || data.traceCode || "...................................."}
              </span>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* 2. IDENTIFIERS ROW (Admission No, PEN No, APAAR ID)       */}
        {/* ========================================================= */}
        <div className="grid grid-cols-12 gap-2 text-[11px] font-bold pt-1">
          <div className="col-span-4 flex items-baseline gap-1">
            <span className="shrink-0">Admission No -</span>
            <span className="border-b border-dotted border-black flex-1 font-mono font-bold text-center px-1 truncate">
              {data.admissionNo || "........................"}
            </span>
          </div>

          <div className="col-span-4 flex items-baseline gap-1">
            <span className="shrink-0">PEN No -</span>
            <span className="border-b border-dotted border-black flex-1 font-mono font-bold text-center px-1 truncate">
              {data.penNo || "........................"}
            </span>
          </div>

          <div className="col-span-4 flex items-baseline gap-1">
            <span className="shrink-0">APAAR ID -</span>
            <span className="border-b border-dotted border-black flex-1 font-mono font-bold text-center px-1 truncate">
              {data.apparId || "........................"}
            </span>
          </div>
        </div>

        {/* ========================================================= */}
        {/* 3. TWO-COLUMN SCHOLAR & PARENT'S INFORMATION              */}
        {/* ========================================================= */}
        <div className="grid grid-cols-2 gap-6 pt-1">
          <div className="space-y-1.5">
            <h4 className="font-black text-[12px] uppercase tracking-wide">
              Scholar Information
            </h4>

            <div className="flex items-baseline gap-1 text-[11px]">
              <span className="font-bold shrink-0">Name -</span>
              <span className="border-b border-dotted border-black flex-1 font-bold uppercase px-1 truncate">
                {data.studentName || ".................................................."}
              </span>
            </div>

            <div className="flex items-baseline gap-1 text-[11px]">
              <span className="font-bold shrink-0">DOB -</span>
              <span className="border-b border-dotted border-black flex-1 font-mono font-bold px-1 truncate">
                {data.dateOfBirthFormatted || ".................................................."}
              </span>
            </div>

            <div className="flex items-baseline gap-2 text-[11px]">
              <div className="flex items-baseline gap-1 flex-1 min-w-0">
                <span className="font-bold shrink-0">Religion -</span>
                <span className="border-b border-dotted border-black flex-1 font-semibold px-1 truncate">
                  {data.religion || "...................."}
                </span>
              </div>
              <div className="flex items-baseline gap-1 flex-1 min-w-0">
                <span className="font-bold shrink-0">Caste -</span>
                <span className="border-b border-dotted border-black flex-1 font-semibold uppercase px-1 truncate">
                  {data.caste || "...................."}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h4 className="font-black text-[12px] uppercase tracking-wide">
              Parent&apos;s Information
            </h4>

            <div className="flex items-baseline gap-1 text-[11px]">
              <span className="font-bold shrink-0">Father Name -</span>
              <span className="border-b border-dotted border-black flex-1 font-bold uppercase px-1 truncate">
                {data.fatherName || ".................................................."}
              </span>
            </div>

            <div className="flex items-baseline gap-1 text-[11px]">
              <span className="font-bold shrink-0">Mother Name -</span>
              <span className="border-b border-dotted border-black flex-1 font-bold uppercase px-1 truncate">
                {data.motherName || ".................................................."}
              </span>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* 4. PREVIOUS INSTITUTION, T.C STATUS & SESSION ROW         */}
        {/* ========================================================= */}
        <div className="grid grid-cols-12 gap-3 items-end pt-1.5 pb-0.5 text-[11px]">
          <div className="col-span-5 space-y-1">
            <span className="font-black block">Last Institution Name</span>
            <div className="border-b border-dotted border-black font-semibold text-[10.5px] truncate min-h-[18px] px-1">
              {data.lastInstitutionName || "................................................"}
            </div>
          </div>

          <div className="col-span-4 text-center space-y-1">
            <span className="font-black block">Previous T.C.</span>
            <div className="flex items-center justify-center gap-2.5 text-[10px] font-bold pt-0.5">
              <span className="flex items-center gap-1">
                <span>Submitted</span>
                <span className="inline-block w-4 h-4 border border-black text-center leading-3 font-black text-xs">
                  {isSubmitted ? "✓" : ""}
                </span>
              </span>
              <span className="text-stone-400 font-normal">/</span>
              <span className="flex items-center gap-1">
                <span>Not Submitted</span>
                <span className="inline-block w-4 h-4 border border-black text-center leading-3 font-black text-xs">
                  {isNotSubmitted ? "✓" : ""}
                </span>
              </span>
            </div>
          </div>

          <div className="col-span-3 space-y-1 text-right">
            <span className="font-black block text-center">Session</span>
            <div className="border-b border-dotted border-black font-mono font-bold text-center text-[11px] truncate min-h-[18px] px-1">
              {data.sessionYear || "............................."}
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* 5. ACADEMIC RECORD HISTORY TABLE                          */}
        {/* ========================================================= */}
        <div className="border border-black overflow-hidden text-[10px]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-black font-black text-center bg-stone-50">
                <th className="w-[15%] py-1 px-1.5 border-r border-black uppercase text-center">
                  Class
                </th>
                <th className="w-[27%] py-1 px-2 border-r border-black uppercase text-center">
                  Date of Admission / Session
                </th>
                <th className="w-[28%] py-1 px-2 border-r border-black uppercase text-center">
                  Result
                </th>
                <th className="w-[30%] py-1 px-2 uppercase text-center">
                  Work &amp; Conduct
                </th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, idx) => (
                <tr
                  key={row.rowKey || `${row.className}-${idx}`}
                  className="border-b border-black last:border-b-0 h-[19px]"
                >
                  <td className="py-0.5 px-1.5 font-bold border-r border-black text-center uppercase whitespace-nowrap">
                    {row.className}
                  </td>
                  <td className="py-0.5 px-2 border-r border-black font-mono text-center text-[9.5px]">
                    {row.dateOfAdmission || ""}
                  </td>
                  <td className="py-0.5 px-2 border-r border-black font-semibold text-center uppercase text-[9.5px]">
                    {row.result || ""}
                  </td>
                  <td className="py-0.5 px-2 font-semibold text-center uppercase text-[9.5px]">
                    {row.workAndConduct || ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* ========================================================= */}
        {/* 6. OFFICIAL DISCHARGE, DUES & CONDUCT RECORD              */}
        {/* ========================================================= */}
        {hasOfficialDetails && (
          <div className="border border-black px-3 py-2 text-[10px] grid grid-cols-2 gap-x-6 gap-y-1 bg-stone-50/50 print:bg-transparent">
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold shrink-0">Class Last Studied:</span>
              <span className="font-semibold uppercase truncate">{data.leavingClass || "—"}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold shrink-0">Promotion Status:</span>
              <span className="font-semibold truncate">{data.promotedTo || "—"}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold shrink-0">General Conduct:</span>
              <span className="font-semibold">{data.conduct || "—"}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold shrink-0">Fee Dues Status:</span>
              <span className="font-mono font-bold">{data.feeDuesStatus || "NIL"}</span>
            </div>
            <div className="col-span-2 flex items-baseline gap-1.5">
              <span className="font-bold shrink-0">Reason for Leaving:</span>
              <span className="font-semibold">{data.reasonForLeaving || "—"}</span>
            </div>
            {data.remarks && (
              <div className="col-span-2 flex items-baseline gap-1.5">
                <span className="font-bold shrink-0">Remarks:</span>
                <span className="italic">{data.remarks}</span>
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* 7. BOTTOM FOOTER SECTION (Removal, QR, Issue Date & Sign) */}
        {/* ========================================================= */}
        <div className="pt-1.5">
          <div className="flex items-start justify-between gap-4">
            {/* Left Footer Block: Date of Removal, Parents Note & QR Trace */}
            <div className="space-y-1.5 text-[11px] flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="font-bold shrink-0">Date of Removal -</span>
                <span className="border-b border-dotted border-black min-w-[180px] font-mono font-bold px-1 inline-block">
                  {data.dateOfRemoval || "...................................."}
                </span>
              </div>

              <div className="text-[10px] font-bold text-stone-900 pt-0.5">
                Note – General Information given by the parents.
              </div>

              {/* Anti-Tamper QR Code & Unified Trace Code */}
              {data.traceCode && (
                <div className="flex items-center gap-2.5 pt-1">
                  {data.qrCodeDataUrl && (
                    <img
                      src={data.qrCodeDataUrl}
                      alt={`Verify ${data.traceCode}`}
                      className="w-12 h-12 border border-stone-300 p-0.5 bg-white shrink-0"
                    />
                  )}
                  <div className="text-[8.5px] font-mono text-stone-600 leading-snug">
                    <div className="font-bold text-stone-900">SEC-TRACE: {data.traceCode}</div>
                    <div>Verify at /verify/{data.traceCode}</div>
                    <div>Town Hall Public High School ERP</div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Footer Block: Issue Date & Principal Signature */}
            <div className="text-right space-y-10 shrink-0 min-w-[230px]">
              <div className="flex items-baseline justify-end gap-1.5 text-[11px]">
                <span className="font-bold shrink-0">Issue Date -</span>
                <span className="border-b border-dotted border-black min-w-[160px] font-mono font-bold text-center px-1 inline-block">
                  {data.issueDateFormatted || "...................................."}
                </span>
              </div>

              <div className="pt-4 text-center">
                <div className="w-48 border-t border-black mx-auto mb-1" />
                <span className="font-black text-[12px] uppercase block tracking-wider font-serif">
                  Principal Signature
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
