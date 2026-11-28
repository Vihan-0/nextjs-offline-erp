import React from 'react';
import { formatReportCardResultBanner } from '@/lib/classHierarchy';
import { formatLowerPrimaryGradeValue } from '@/lib/dualGrade';

export interface LowerPrimaryReportCardData {
  srNumber: string;
  studentName: string;
  dateOfBirth: string;
  fatherName: string;
  motherName: string;
  address: string;
  classAndSection: string;
  rawClassName?: string;
  contactNo: string;
  branch?: string;
  aadhaarNo?: string;
  sessionYear?: string;

  // Grade assessments key -> { term1, term2, term3, term4 }
  // Strictly Letter Grades on printed card: "A+", "A", "B", "C"
  assessments?: Record<
    string,
    { term1?: string; term2?: string; term3?: string; term4?: string }
  >;

  attendance?: string;
  resultStatus?: string;
  promotedToClass?: string;
  passedAndPromotedToClass?: string;
  teacherRemark?: string;
  schoolReopenOn?: string;
  traceCode?: string;
  qrCodeDataUrl?: string;
}

interface LowerPrimaryReportCardProps {
  data: LowerPrimaryReportCardData;
  className?: string;
}

// Curriculum breakdown for Academic Subjects (clean single-line strings, NO embedded \n!)
export const LOWER_PRIMARY_ACADEMIC_SUBJECTS = {
  left: [
    {
      subject: 'English',
      components: ['Literature/Language', 'Writing / Dictation', 'Reading / Recitation'],
    },
    {
      subject: 'Hindi',
      components: ['Literature/Language', 'Writing / Dictation', 'Reading / Recitation'],
    },
    {
      subject: 'Mathematics',
      components: ['Logic and calculation', 'Mental ability', 'Oral'],
    },
  ],
  right: [
    {
      subject: 'Environmental Education',
      components: ['Written', 'Project / Oral'],
    },
    {
      subject: 'General Awareness',
      components: ['Written', 'Oral'],
    },
    {
      subject: 'Computer',
      components: ['Theory/Practical'],
    },
    {
      subject: 'Art & Craft',
      components: ['Sketching/coloring origami'],
    },
    {
      subject: 'PT/Game',
      isFullSpan: true,
      components: ['PT/Game'],
    },
  ],
};

export function getLowerPrimaryAcademicKey(subject: string, component: string): string {
  return subject === 'PT/Game' ? 'PT/Game' : `${subject} - ${component}`;
}

export const LOWER_PRIMARY_DEVELOPMENTAL = [
  {
    category: 'Creative Development',
    items: [
      'Learning through Audio-Visual Aids',
      'Freehand Drawing Colouring',
      'Dance/Music',
    ],
  },
  {
    category: 'Physical & Motor Skill',
    items: [
      'Gross Motor Development',
      'Motor Development',
      'Freehand Co-ordination',
    ],
  },
  {
    category: 'Social Development',
    items: [
      'Courtesy and Politeness',
      'Friendliness',
      'Willingness to Learn',
      'Regularity Awareness of Personal Hygiene',
      'Eating Habits',
    ],
  },
  {
    category: 'Personality Development',
    items: ['Confidence', 'Independence', 'Responsibility'],
  },
];

export function LowerPrimaryReportCard({
  data,
  className = '',
}: LowerPrimaryReportCardProps) {
  const sessionYear = data.sessionYear || '2026-2027';
  const branch = data.branch || 'MAIN BRANCH';
  const aadhaarNo = data.aadhaarNo || '—';
  const schoolReopenOn = data.schoolReopenOn || '—';
  const attendance = data.attendance || '—';
  const teacherRemark = data.teacherRemark || '—';

  const resultBanner = formatReportCardResultBanner(
    data.resultStatus,
    data.promotedToClass ?? data.passedAndPromotedToClass,
    data.rawClassName || data.classAndSection
  );

  // Enforce strict 4-band Letter Grades (A+, A, B, C) aligned with the printed legend, preserving dual "A / B" values
  const getTermGrade = (key: string, term: 'term1' | 'term2' | 'term3' | 'term4') => {
    const val = data.assessments?.[key]?.[term] || '';
    return formatLowerPrimaryGradeValue(val);
  };

  return (
    <div
      className={`lower-primary-report-card-root bg-white text-stone-900 mx-auto select-none print:m-0 print:p-0 ${className}`}
      style={{
        width: '210mm',
        minHeight: '297mm',
        boxSizing: 'border-box',
        fontFamily: "'Calibri', 'Arial', sans-serif",
      }}
    >
      <div className="p-3 bg-white h-full flex flex-col justify-between">
        <div className="border-[2.5px] border-[#0f2e60] p-2 flex flex-col justify-between h-full space-y-1.5 text-[11px] leading-tight">
          {/* 1. TOP HEADER SECTION */}
          <div className="relative pt-1 pb-1 px-2 border-b border-[#0f2e60]/30">
            <div className="absolute left-2 top-0 bottom-0 flex items-center">
              <div className="w-16 h-16 relative overflow-hidden rounded-full border border-stone-200 shadow-xs bg-white">
                <img
                  src="/thphslogo.jpeg"
                  alt="Town Hall Public High School Logo"
                  className="w-full h-full object-contain block"
                />
              </div>
            </div>

            <div className="text-center pl-16 pr-4">
              <p className="text-[#c01818] italic font-serif text-[13px] tracking-wide font-medium">
                “A Tradition In Quality Education”
              </p>
              <h1 className="text-[20px] font-black text-[#c01818] tracking-tight uppercase leading-tight font-sans">
                TOWN HALL PUBLIC HIGH SCHOOL
              </h1>
              <h2 className="text-[12.5px] font-bold text-[#c01818] tracking-wider uppercase mt-0.5">
                PROGRESS REPORT- Lower Primary (Classes I – II)
              </h2>
              <p className="text-[12px] font-bold text-[#0f2e60] mt-0.5">
                Session – {sessionYear}
              </p>
            </div>
          </div>

          {/* 2. STUDENT INFORMATION TABLE */}
          <div className="border border-[#0f2e60] overflow-hidden text-[10.5px]">
            <table className="w-full border-collapse">
              <tbody>
                <tr className="border-b border-[#0f2e60]">
                  <td className="w-[18%] py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">STUDENT&apos;S NAME</td>
                  <td className="w-[32%] py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.studentName}</td>
                  <td className="w-[20%] py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">CLASS &amp; SECTION</td>
                  <td className="w-[30%] py-0.5 px-2 font-bold text-stone-900 uppercase">{data.classAndSection}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">DATE OF BIRTH</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.dateOfBirth}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">S.R NUMBER</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase font-mono">{data.srNumber}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">FATHER&apos;S NAME</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.fatherName}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">CONTACT NO.</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{data.contactNo}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">MOTHER&apos;S NAME</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.motherName}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">BRANCH</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{branch}</td>
                </tr>
                <tr>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">ADDRESS</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60] truncate max-w-[200px]" title={data.address}>{data.address}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/60">AADHAAR NO.</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{aadhaarNo}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 3. ACADEMIC EVALUATION (LEFT & RIGHT TABLES) */}
          <div className="grid grid-cols-2 gap-0 border border-[#0f2e60] text-[10px]">
            {/* LEFT TABLE */}
            <div className="border-r border-[#0f2e60]">
              <table className="w-full border-collapse h-full">
                <thead>
                  <tr className="border-b border-[#0f2e60] bg-stone-50/80">
                    <th className="py-1 px-1 text-center font-bold text-[#c01818] uppercase border-r border-[#0f2e60]" colSpan={2}>SUBJECT</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">I</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">II</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">III</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818]">IV</th>
                  </tr>
                </thead>
                <tbody>
                  {LOWER_PRIMARY_ACADEMIC_SUBJECTS.left.map((subj, sIdx) =>
                    subj.components.map((comp, cIdx) => {
                      const key = getLowerPrimaryAcademicKey(subj.subject, comp);
                      const isLastOverall =
                        sIdx === LOWER_PRIMARY_ACADEMIC_SUBJECTS.left.length - 1 &&
                        cIdx === subj.components.length - 1;
                      return (
                        <tr key={key} className={isLastOverall ? '' : 'border-b border-[#0f2e60]'}>
                          {cIdx === 0 && (
                            <td rowSpan={subj.components.length} className="w-7 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60] bg-stone-50/40 align-middle py-1">
                              <div className="[writing-mode:vertical-rl] rotate-180 tracking-widest uppercase font-bold text-[10px] mx-auto">
                                {subj.subject}
                              </div>
                            </td>
                          )}
                          <td className="py-1 px-1.5 font-medium border-r border-[#0f2e60]">{comp}</td>
                          {(['term1', 'term2', 'term3', 'term4'] as const).map((term, tIdx) => {
                            const g = getTermGrade(key, term);
                            const isDual = g.includes('/');
                            return (
                              <td
                                key={term}
                                className={`text-center font-bold whitespace-nowrap px-0.5 ${isDual ? 'text-[8.5px] tracking-tighter' : ''} ${tIdx < 3 ? 'border-r border-[#0f2e60]' : ''}`}
                              >
                                {g}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* RIGHT TABLE */}
            <div>
              <table className="w-full border-collapse h-full">
                <thead>
                  <tr className="border-b border-[#0f2e60] bg-stone-50/80">
                    <th className="py-1 px-1 text-center font-bold text-[#c01818] uppercase border-r border-[#0f2e60]" colSpan={2}>SUBJECT</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">I</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">II</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">III</th>
                    <th className="w-10 py-1 text-center font-bold text-[#c01818]">IV</th>
                  </tr>
                </thead>
                <tbody>
                  {LOWER_PRIMARY_ACADEMIC_SUBJECTS.right.map((subj, sIdx) =>
                    subj.components.map((comp, cIdx) => {
                      const key = getLowerPrimaryAcademicKey(subj.subject, comp);
                      const isLastOverall =
                        sIdx === LOWER_PRIMARY_ACADEMIC_SUBJECTS.right.length - 1 &&
                        cIdx === subj.components.length - 1;
                      if ('isFullSpan' in subj && subj.isFullSpan) {
                        return (
                          <tr key={key} className={isLastOverall ? '' : 'border-b border-[#0f2e60]'}>
                            <td colSpan={2} className="py-1.5 px-2 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60] bg-stone-50/40">
                              {subj.subject}
                            </td>
                            {(['term1', 'term2', 'term3', 'term4'] as const).map((term, tIdx) => {
                              const g = getTermGrade(key, term);
                              const isDual = g.includes('/');
                              return (
                                <td
                                  key={term}
                                  className={`text-center font-bold whitespace-nowrap px-0.5 ${isDual ? 'text-[8.5px] tracking-tighter' : ''} ${tIdx < 3 ? 'border-r border-[#0f2e60]' : ''}`}
                                >
                                  {g}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      }
                      return (
                        <tr key={key} className={isLastOverall ? '' : 'border-b border-[#0f2e60]'}>
                          {cIdx === 0 && (
                            <td rowSpan={subj.components.length} className="w-20 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60] bg-stone-50/40 p-1 align-middle leading-tight">
                              {subj.subject}
                            </td>
                          )}
                          <td className="py-1 px-1.5 font-medium border-r border-[#0f2e60] leading-tight">{comp}</td>
                          {(['term1', 'term2', 'term3', 'term4'] as const).map((term, tIdx) => {
                            const g = getTermGrade(key, term);
                            const isDual = g.includes('/');
                            return (
                              <td
                                key={term}
                                className={`text-center font-bold whitespace-nowrap px-0.5 ${isDual ? 'text-[8.5px] tracking-tighter' : ''} ${tIdx < 3 ? 'border-r border-[#0f2e60]' : ''}`}
                              >
                                {g}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. DEVELOPMENTAL DOMAIN EVALUATION */}
          <div className="border border-[#0f2e60] text-[10px]">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[#0f2e60] bg-stone-50/80">
                  <th className="py-1 px-2 text-center font-bold text-[#c01818] uppercase border-r border-[#0f2e60]" colSpan={2}>SUBJECT</th>
                  <th className="w-16 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">I</th>
                  <th className="w-16 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">II</th>
                  <th className="w-16 py-1 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">III</th>
                  <th className="w-16 py-1 text-center font-bold text-[#c01818]">IV</th>
                </tr>
              </thead>
              <tbody>
                {LOWER_PRIMARY_DEVELOPMENTAL.map((domain, dIdx) =>
                  domain.items.map((item, iIdx) => {
                    const isLastOverall =
                      dIdx === LOWER_PRIMARY_DEVELOPMENTAL.length - 1 &&
                      iIdx === domain.items.length - 1;
                    return (
                      <tr key={item} className={isLastOverall ? '' : 'border-b border-[#0f2e60]'}>
                        {iIdx === 0 && (
                          <td rowSpan={domain.items.length} className="w-[18%] p-1 text-left font-bold text-[#0f2e60] border-r border-[#0f2e60] bg-stone-50/40 align-middle leading-tight">
                            {domain.category}
                          </td>
                        )}
                        <td className="py-0.5 px-2 font-medium border-r border-[#0f2e60]">{item}</td>
                        {(['term1', 'term2', 'term3', 'term4'] as const).map((term, tIdx) => {
                          const g = getTermGrade(item, term);
                          const isDual = g.includes('/');
                          return (
                            <td
                              key={term}
                              className={`text-center font-bold whitespace-nowrap px-0.5 ${isDual ? 'text-[9.5px]' : ''} ${tIdx < 3 ? 'border-r border-[#0f2e60]' : ''}`}
                            >
                              {g}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 5. ATTENDANCE & DYNAMIC PROMOTION/RESULT ROW */}
          <div className="border border-[#0f2e60] grid grid-cols-2 text-[10.5px]">
            <div className="py-1 px-2 border-r border-[#0f2e60] flex items-center gap-2">
              <span className="font-bold text-[#0f2e60]">Attendance :-</span>
              <span className="font-semibold text-stone-800">{attendance}</span>
            </div>
            <div className="py-1 px-2 flex items-center gap-2">
              <span className="font-bold text-[#0f2e60]">{resultBanner.label}</span>
              <span className={`font-bold uppercase ${resultBanner.tone === 'detained' ? 'text-red-700' : 'text-[#c01818]'}`}>
                {resultBanner.value || ''}
              </span>
            </div>
          </div>

          {/* 6. TEACHER'S REMARK ROW */}
          <div className="border border-[#0f2e60] py-1 px-2 text-[10.5px] flex items-center gap-3">
            <span className="font-bold text-[#0f2e60] whitespace-nowrap">Teacher&apos;s Remark :</span>
            <span className="font-bold text-stone-900 tracking-wide uppercase text-[10px]">
              {teacherRemark}
            </span>
          </div>

          {/* 7. FOUR SIGNATURE BLOCKS */}
          <div className="grid grid-cols-4 gap-2 pt-5 pb-1 text-center text-[9.5px]">
            <div>
              <div className="border-b border-[#0f2e60] mb-1 h-3" />
              <p className="font-bold text-[#c01818]">Class Teacher&apos;s Signature</p>
            </div>
            <div>
              <div className="border-b border-[#0f2e60] mb-1 h-3" />
              <p className="font-bold text-[#c01818]">Checker&apos;s Signature</p>
            </div>
            <div>
              <div className="border-b border-[#0f2e60] mb-1 h-3" />
              <p className="font-bold text-[#c01818]">Principal&apos;s Signature</p>
            </div>
            <div>
              <div className="border-b border-[#0f2e60] mb-1 h-3" />
              <p className="font-bold text-[#c01818]">Parent&apos;s/Guardian&apos;s Signature</p>
            </div>
          </div>

          {/* 8. INDICATION GRADING KEY TABLE */}
          <div className="border border-[#0f2e60] text-[9.5px]">
            <table className="w-full border-collapse">
              <tbody>
                <tr className="border-b border-[#0f2e60]">
                  <td className="w-[18%] py-0.5 px-2 font-bold text-[#c01818] border-r border-[#0f2e60] bg-stone-50/50">INDICATION:-</td>
                  <td className="w-[15%] py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">A+</td>
                  <td className="w-[15%] py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">A</td>
                  <td className="w-[15%] py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">B</td>
                  <td className="py-0.5 text-center font-bold text-[#c01818]">C</td>
                </tr>
                <tr>
                  <td className="border-r border-[#0f2e60] bg-stone-50/50"></td>
                  <td className="py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">BEST</td>
                  <td className="py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">VERY GOOD</td>
                  <td className="py-0.5 text-center font-bold text-[#c01818] border-r border-[#0f2e60]">GOOD</td>
                  <td className="py-0.5 text-center font-bold text-[#c01818]">SPECIAL ATTENTION REQUIRED</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 9. SCHOOL REOPEN BAR & ANTI-TAMPER VERIFICATION */}
          <div className="border border-[#0f2e60] py-1 px-2 text-[10px] flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#c01818]">School Reopen on :-</span>
                <span className="font-bold text-stone-900">{schoolReopenOn}</span>
              </div>
              {data.traceCode && (
                <div className="text-[7.5px] font-mono text-stone-600">
                  SECURITY TRACE: <strong>{data.traceCode}</strong> • Scan QR to verify authentic marks
                </div>
              )}
            </div>

            {data.qrCodeDataUrl && (
              <div className="shrink-0 flex flex-col items-center bg-white p-0.5 border border-[#0f2e60] rounded">
                <img src={data.qrCodeDataUrl} alt="Security QR" className="w-10 h-10 object-contain block" />
                <span className="text-[5.5px] font-mono font-bold text-[#0f2e60]">VERIFY</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[#0f2e60] text-[9px] font-black uppercase tracking-widest pt-0.5 border-t border-dotted border-stone-300">
            <span>TOWN HALL PUBLIC HIGH SCHOOL</span>
            <span className="font-mono font-normal text-[7.5px] text-stone-500">
              {data.traceCode ? `TRACE: ${data.traceCode}` : "OFFICIAL PROGRESS RECORD"}
            </span>
            <span>VERIFIED LEDGER</span>
          </div>
        </div>
      </div>
    </div>
  );
}
