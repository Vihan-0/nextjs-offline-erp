import React from 'react';
import {
  evaluateMarkForAggregate,
  formatReportCardResultBanner,
  getSeniorClassHeaderLabel,
} from '@/lib/classHierarchy';

export interface ClassIXSubjectMarks {
  assessment1?: number | string;
  halfYearly?: number | string;
  assessment2?: number | string;
  annual?: number | string;
  grandTotal?: number | string;
  grade?: string;
}

export interface ClassIXProjectGrades {
  halfYearly?: string;
  annual?: string;
}

export type TraitRating = 'Always' | 'Most of the time' | 'Some-time' | 'Rarely' | 'Never';

export interface PersonalityTraitRecord {
  halfYearly?: TraitRating;
  annual?: TraitRating;
}

export interface ClassIXReportCardData {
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

  subjectMarks?: Record<string, ClassIXSubjectMarks>;
  projectGrades?: Record<string, ClassIXProjectGrades>;
  personalityTraits?: Record<string, PersonalityTraitRecord>;

  rankInClass?: string;
  attendanceHalfYearly?: string;
  attendanceAnnual?: string;
  resultStatus?: string;
  promotedToClass?: string;
  passedAndPromotedToClass?: string;
  teacherRemark?: string;
  traceCode?: string;
  qrCodeDataUrl?: string;
}

export interface ClassIXReportCardProps {
  data: ClassIXReportCardData;
  className?: string;
  isEditable?: boolean;
  onMarkChange?: (subject: string, field: "assessment1" | "halfYearly" | "assessment2" | "annual", value: string) => void;
  onMarkBlur?: (subject: string, field: "assessment1" | "halfYearly" | "assessment2" | "annual", value: string) => void;
  onProjectGradeChange?: (subject: string, term: "halfYearly" | "annual", grade: string) => void;
  onTraitChange?: (trait: string, term: "halfYearly" | "annual", rating: TraitRating) => void;
}

export const CLASS_IX_SUBJECTS: string[] = [
  'ENGLISH',
  'HINDI',
  'MATHS/HOME SCIENCE',
  'SOCIAL SCIENCE',
  'SCIENCE',
  'COMPUTER/COMMERCE/ART',
];

export const CLASS_IX_PROJECT_SUBJECTS = {
  left: ['HINDI', 'ENGLISH', 'SCIENCE', 'SOCIAL SCIENCE'],
  right: [
    'COMPUTER/COMMERCE/ART',
    "MATHEMATIC'S/HOME SCIENCE",
    'MORAL SCIENCE & PHYSICAL EDUCATION',
  ],
};

export const CLASS_IX_PERSONALITY_TRAITS: string[] = [
  'Is Disciplined',
  'Is Respectful',
  'Is Neat in Appearance',
  'Is Punctual to School',
  'Is Regular in Work',
  'Follows Instructions',
];

export const RATING_OPTIONS: TraitRating[] = [
  'Always',
  'Most of the time',
  'Some-time',
  'Rarely',
  'Never',
];

/**
 * Continuous CBSE Senior Wing Grading Scale with ZERO floating-point gaps:
 * >90: A1 | >80..90: A2 | >70..80: B1 | >60..70: B2 | >50..60: C1 | >40..50: C2 | >=33..40: D | >=21..<33: E1 | <21: E2
 */
export function getClassIXGrade(score: number): string {
  if (score > 90) return 'A1';
  if (score > 80) return 'A2';
  if (score > 70) return 'B1';
  if (score > 60) return 'B2';
  if (score > 50) return 'C1';
  if (score > 40) return 'C2';
  if (score >= 33) return 'D';
  if (score >= 21) return 'E1';
  return 'E2';
}

export function ClassIXReportCard({
  data,
  className = '',
  isEditable = false,
  onMarkChange,
  onMarkBlur,
  onProjectGradeChange,
  onTraitChange,
}: ClassIXReportCardProps) {
  const sessionYear = data.sessionYear || '2026-2027';
  const branch = data.branch || 'MAIN BRANCH';
  const aadhaarNo = data.aadhaarNo || '—';
  const rankInClass = data.rankInClass || '—';
  const attendanceHY = data.attendanceHalfYearly || '—';
  const attendanceAnnual = data.attendanceAnnual || '—';
  const teacherRemark = data.teacherRemark || '';

  const dynamicClassHeader = getSeniorClassHeaderLabel(data.rawClassName || data.classAndSection);
  const resultBanner = formatReportCardResultBanner(
    data.resultStatus,
    data.promotedToClass ?? data.passedAndPromotedToClass,
    data.rawClassName || data.classAndSection
  );

  const GRADE_SELECT_OPTIONS = ['', 'A+', 'A', 'B', 'C'];

  const renderProjectCell = (subj: string, term: 'halfYearly' | 'annual') => {
    const val = data.projectGrades?.[subj]?.[term] || '';
    if (!isEditable) return val || '—';
    return (
      <select
        value={val}
        onChange={(e) => onProjectGradeChange?.(subj, term, e.target.value)}
        className="w-full text-center py-0 px-0.5 bg-indigo-50/60 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 outline-none text-[9.5px] print:border-none print:bg-transparent print:appearance-none cursor-pointer"
      >
        {GRADE_SELECT_OPTIONS.map((g) => (
          <option key={g} value={g}>
            {g || '—'}
          </option>
        ))}
      </select>
    );
  };

  // Mathematically consistent Totals & Percentage Engine (with AB/0 denominator integrity)
  let sumAss1 = 0;
  let maxAss1 = 0;
  let sumHY = 0;
  let maxHY = 0;
  let sumAss2 = 0;
  let maxAss2 = 0;
  let sumAnnual = 0;
  let maxAnnual = 0;
  let sumGrandTotal = 0;
  let totalMaxMarksEntered = 0;
  let totalMarksObtainedEntered = 0;

  const subjectRows = CLASS_IX_SUBJECTS.map((subj) => {
    const record = data.subjectMarks?.[subj] || {};
    const eA1 = evaluateMarkForAggregate(record.assessment1, undefined, 20);
    const eHy = evaluateMarkForAggregate(record.halfYearly, undefined, 80);
    const eA2 = evaluateMarkForAggregate(record.assessment2, undefined, 20);
    const eAnn = evaluateMarkForAggregate(record.annual, undefined, 80);

    let subjectEarned = 0;
    let subjectMax = 0;

    if (eA1.counted) {
      subjectEarned += eA1.obtained;
      subjectMax += eA1.max;
      sumAss1 += eA1.obtained;
      maxAss1 += eA1.max;
    }
    if (eHy.counted) {
      subjectEarned += eHy.obtained;
      subjectMax += eHy.max;
      sumHY += eHy.obtained;
      maxHY += eHy.max;
    }
    if (eA2.counted) {
      subjectEarned += eA2.obtained;
      subjectMax += eA2.max;
      sumAss2 += eA2.obtained;
      maxAss2 += eA2.max;
    }
    if (eAnn.counted) {
      subjectEarned += eAnn.obtained;
      subjectMax += eAnn.max;
      sumAnnual += eAnn.obtained;
      maxAnnual += eAnn.max;
    }

    totalMarksObtainedEntered += subjectEarned;
    totalMaxMarksEntered += subjectMax;

    // Consistent Grand Total = exact cumulative marks earned in this subject (out of subjectMax)
    // Guarantees: sumGrandTotal === sumAss1 + sumHY + sumAss2 + sumAnnual
    // and overallPercentage === (sumGrandTotal / totalMaxMarksEntered) * 100
    const grandTotal = subjectMax > 0 ? Math.round(subjectEarned * 10) / 10 : null;
    if (grandTotal !== null) {
      sumGrandTotal += grandTotal;
    }

    let calculatedGrade = '';
    if (subjectMax > 0) {
      const subjectPercentage = (subjectEarned / subjectMax) * 100;
      calculatedGrade = getClassIXGrade(subjectPercentage);
    }

    return {
      name: subj,
      assessment1: record.assessment1 ?? '',
      halfYearly: record.halfYearly ?? '',
      assessment2: record.assessment2 ?? '',
      annual: record.annual ?? '',
      grandTotal: grandTotal !== null ? `${grandTotal}/${subjectMax}` : '',
      grade: calculatedGrade || record.grade || '',
    };
  });

  const round1 = (n: number) => Math.round(n * 10) / 10;
  const overallPercentage =
    totalMaxMarksEntered > 0
      ? ((totalMarksObtainedEntered / totalMaxMarksEntered) * 100).toFixed(1)
      : '';

  const ass1Pct = maxAss1 > 0 ? ((sumAss1 / maxAss1) * 100).toFixed(1) + '%' : '';
  const hyPct = maxHY > 0 ? ((sumHY / maxHY) * 100).toFixed(1) + '%' : '';
  const ass2Pct = maxAss2 > 0 ? ((sumAss2 / maxAss2) * 100).toFixed(1) + '%' : '';
  const annPct = maxAnnual > 0 ? ((sumAnnual / maxAnnual) * 100).toFixed(1) + '%' : '';

  return (
    <div
      className={`class-ix-report-card-root bg-white text-stone-900 mx-auto select-none print:m-0 print:p-0 ${className}`}
      style={{
        width: '210mm',
        minHeight: '297mm',
        boxSizing: 'border-box',
        fontFamily: "'Calibri', 'Arial', sans-serif",
      }}
    >
      <div className="p-3 bg-white h-full flex flex-col justify-between">
        <div className="border-[2.5px] border-[#0f2e60] p-2 flex flex-col justify-between h-full space-y-1 text-[10.5px] leading-tight">
          {/* 1. TOP HEADER (Dynamic Class Roman Header: IX / X / XI / XII) */}
          <div className="relative pt-0.5 pb-1 px-2 border-b border-[#0f2e60]/30">
            <div className="absolute left-2 top-0 bottom-0 flex items-center">
              <div className="w-14 h-14 relative overflow-hidden rounded-full border border-stone-200 shadow-xs bg-white">
                <img src="/thphslogo.jpeg" alt="Town Hall Public High School Logo" className="w-full h-full object-contain block" />
              </div>
            </div>

            <div className="text-center pl-14 pr-2">
              <p className="text-[#c01818] italic font-serif text-[12px] tracking-wide font-semibold">
                “A Tradition In Quality Education”
              </p>
              <h1 className="text-[19px] font-black text-[#c01818] tracking-tight uppercase leading-tight font-sans">
                TOWN HALL PUBLIC HIGH SCHOOL
              </h1>
              <h2 className="text-[12px] font-bold text-[#c01818] tracking-wider uppercase mt-0.5">
                PROGRESS REPORT {dynamicClassHeader}
              </h2>
              <p className="text-[11px] font-bold text-[#0f2e60] mt-0.5">
                Session - {sessionYear}
              </p>
            </div>
          </div>

          {/* 2. STUDENT INFORMATION TABLE */}
          <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
            <table className="w-full border-collapse">
              <tbody>
                <tr className="border-b border-[#0f2e60]">
                  <td className="w-[18%] py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">STUDENT&apos;S NAME</td>
                  <td className="w-[32%] py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.studentName}</td>
                  <td className="w-[20%] py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">CLASS &amp; SECTION</td>
                  <td className="w-[30%] py-0.5 px-2 font-bold text-stone-900 uppercase">{data.classAndSection}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">DATE OF BIRTH</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.dateOfBirth}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">S.R NUMBER</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase font-mono">{data.srNumber}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">FATHER&apos;S NAME</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.fatherName}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">CONTACT NO.</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{data.contactNo}</td>
                </tr>
                <tr className="border-b border-[#0f2e60]">
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">MOTHER&apos;S NAME</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">{data.motherName}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">BRANCH</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{branch}</td>
                </tr>
                <tr>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">ADDRESS</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase border-r border-[#0f2e60] truncate max-w-[200px]" title={data.address}>{data.address}</td>
                  <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] bg-stone-50/70">AADHAAR NO.</td>
                  <td className="py-0.5 px-2 font-bold text-stone-900 uppercase">{aadhaarNo}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 3. ACADEMIC ASSESSMENT TABLE */}
          <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
            <table className="w-full border-collapse text-center">
              <thead>
                <tr className="border-b border-[#0f2e60] bg-stone-50 font-black text-[#c01818] leading-tight">
                  <th className="w-[27%] py-1.5 px-2 text-left border-r border-[#0f2e60] uppercase tracking-wide">SUBJECT</th>
                  <th className="w-[12%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">ASSESSMENT-1<br />(20)</th>
                  <th className="w-[13%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">HALF YEARLY<br />EXAM (80)</th>
                  <th className="w-[12%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">ASSESSMENT-2<br />(20)</th>
                  <th className="w-[13%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">ANNUAL<br />EXAM (80)</th>
                  <th className="w-[13%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">GRAND<br />TOTAL</th>
                  <th className="w-[10%] py-1 px-1 uppercase text-[9.5px]">GRADE</th>
                </tr>
              </thead>
              <tbody>
                {subjectRows.map((row) => (
                  <tr key={row.name} className="border-b border-[#0f2e60] h-[20px]">
                    <td className="py-0.5 px-2 text-left font-bold text-stone-900 border-r border-[#0f2e60] whitespace-nowrap">{row.name}</td>
                    {(["assessment1", "halfYearly", "assessment2", "annual"] as const).map((field) => (
                      <td key={field} className="py-0 px-0.5 font-semibold text-stone-800 border-r border-[#0f2e60]">
                        {isEditable ? (
                          <input
                            type="text"
                            value={row[field] ?? ''}
                            onChange={(e) => onMarkChange?.(row.name, field, e.target.value)}
                            onBlur={(e) => onMarkBlur?.(row.name, field, e.target.value)}
                            className="w-full h-full text-center py-0 px-0.5 bg-indigo-50/40 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 outline-none text-[10px] print:border-none print:bg-transparent print:p-0"
                            placeholder="—"
                          />
                        ) : row[field]}
                      </td>
                    ))}
                    <td className="py-0.5 px-1 font-black text-stone-900 border-r border-[#0f2e60] bg-blue-50/20">{row.grandTotal}</td>
                    <td className="py-0.5 px-1 font-black text-[#0f2e60] text-center">{row.grade}</td>
                  </tr>
                ))}

                {/* Total Row */}
                <tr className="border-b border-[#0f2e60] font-bold text-stone-900 bg-stone-100/70 h-[20px]">
                  <td className="py-0.5 px-2 text-left text-[#0f2e60] font-black border-r border-[#0f2e60] uppercase">TOTAL</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxAss1 > 0 ? round1(sumAss1) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxHY > 0 ? round1(sumHY) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxAss2 > 0 ? round1(sumAss2) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxAnnual > 0 ? round1(sumAnnual) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] font-black text-[#c01818]">
                    {totalMaxMarksEntered > 0 ? `${round1(sumGrandTotal)}/${totalMaxMarksEntered}` : ''}
                  </td>
                  <td className="py-0.5 px-1 font-black text-[#0f2e60]">
                    {overallPercentage ? getClassIXGrade(parseFloat(overallPercentage)) : ''}
                  </td>
                </tr>

                {/* Percentage Row */}
                <tr className="font-bold text-stone-800 bg-stone-50/80 h-[20px]">
                  <td className="py-0.5 px-2 text-left text-[#0f2e60] font-black border-r border-[#0f2e60] uppercase">PERCENTAGE</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{ass1Pct}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{hyPct}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{ass2Pct}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{annPct}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] font-black text-[#c01818] text-[9.5px]">
                    {overallPercentage ? `${overallPercentage}%` : ''}
                  </td>
                  <td className="py-0.5 px-1" />
                </tr>
              </tbody>
            </table>
          </div>

          {/* 4. GRADES :- IN PROJECT SECTION */}
          <div className="space-y-0.5">
            <h3 className="text-center font-black text-[#c01818] tracking-wider text-[11px] uppercase">GRADES :- IN PROJECT</h3>
            <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-[#0f2e60] bg-stone-50/70 font-black text-[#c01818] text-[9.5px] text-center">
                    <th className="w-[24%] py-0.5 px-1.5 text-left border-r border-[#0f2e60] uppercase">SUBJECT</th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">HALF YEARLY</th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">ANNUAL</th>
                    <th className="w-[24%] py-0.5 px-1.5 text-left border-r border-[#0f2e60] uppercase">SUBJECT</th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">HALF YEARLY</th>
                    <th className="w-[13%] py-0.5 px-1 uppercase">ANNUAL</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">HINDI</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('HINDI', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('HINDI', 'annual')}</td>
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">COMPUTER/COMMERCE/ART</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('COMPUTER/COMMERCE/ART', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60]">{renderProjectCell('COMPUTER/COMMERCE/ART', 'annual')}</td>
                  </tr>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">ENGLISH</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('ENGLISH', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('ENGLISH', 'annual')}</td>
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">MATHEMATIC&apos;S/HOME SCIENCE</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell("MATHEMATIC'S/HOME SCIENCE", 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60]">{renderProjectCell("MATHEMATIC'S/HOME SCIENCE", 'annual')}</td>
                  </tr>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">SCIENCE</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('SCIENCE', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('SCIENCE', 'annual')}</td>
                    <td rowSpan={2} className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60] align-middle">MORAL SCIENCE &amp; PHYSICAL EDUCATION</td>
                    <td rowSpan={2} className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60] align-middle">{renderProjectCell('MORAL SCIENCE & PHYSICAL EDUCATION', 'halfYearly')}</td>
                    <td rowSpan={2} className="py-0.5 px-1 text-center font-bold text-[#0f2e60] align-middle">{renderProjectCell('MORAL SCIENCE & PHYSICAL EDUCATION', 'annual')}</td>
                  </tr>
                  <tr className="h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">SOCIAL SCIENCE</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('SOCIAL SCIENCE', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderProjectCell('SOCIAL SCIENCE', 'annual')}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. PERSONALITY DEVELOPMENT, ATTENDANCE & TEACHER REMARK */}
          <div className="border border-[#0f2e60] overflow-hidden text-[9.5px]">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[#0f2e60] font-black text-[#c01818] bg-stone-50/70 text-center">
                  <th rowSpan={2} className="w-[27%] py-1 px-1.5 text-left border-r border-[#0f2e60] uppercase text-[10px]">PERSONALITY<br />DEVELOPMENT</th>
                  <th colSpan={5} className="py-0.5 border-r border-[#0f2e60] uppercase text-[10px]">HALF YEARLY</th>
                  <th colSpan={5} className="py-0.5 uppercase text-[10px]">ANNUAL</th>
                </tr>
                <tr className="border-b border-[#0f2e60] font-bold text-[#0f2e60] bg-white text-center text-[8.5px]">
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Always</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60] leading-none">Most of<br />the time</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Some-time</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Rarely</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Never</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Always</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60] leading-none">Most of<br />the time</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Some-time</th>
                  <th className="w-[7.3%] py-0.5 px-0.5 border-r border-[#0f2e60]">Rarely</th>
                  <th className="w-[7.3%] py-0.5 px-0.5">Never</th>
                </tr>
              </thead>
              <tbody>
                {CLASS_IX_PERSONALITY_TRAITS.map((trait) => {
                  const traitData = data.personalityTraits?.[trait] || {};
                  return (
                    <tr key={trait} className="border-b border-[#0f2e60] h-[17px]">
                      <td className="py-0.5 px-1.5 font-bold text-stone-900 border-r border-[#0f2e60] whitespace-nowrap">{trait}</td>
                      {RATING_OPTIONS.map((opt) => (
                        <td
                          key={`hy-${opt}`}
                          onClick={() => isEditable && onTraitChange?.(trait, 'halfYearly', opt)}
                          className={`py-0.5 px-0.5 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60] text-[11px] ${isEditable ? 'cursor-pointer hover:bg-indigo-100/50 select-none' : ''}`}
                        >
                          {traitData.halfYearly === opt ? '✓' : ''}
                        </td>
                      ))}
                      {RATING_OPTIONS.map((opt, idx) => (
                        <td
                          key={`ann-${opt}`}
                          onClick={() => isEditable && onTraitChange?.(trait, 'annual', opt)}
                          className={`py-0.5 px-0.5 text-center font-bold text-[#0f2e60] text-[11px] ${idx < 4 ? 'border-r border-[#0f2e60]' : ''} ${isEditable ? 'cursor-pointer hover:bg-indigo-100/50 select-none' : ''}`}
                        >
                          {traitData.annual === opt ? '✓' : ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}

                <tr className="border-b border-[#0f2e60] h-[19px] font-bold text-stone-900 bg-stone-50/50">
                  <td className="py-0.5 px-1.5 text-[#0f2e60] uppercase border-r border-[#0f2e60] font-black">Rank in Class</td>
                  <td colSpan={4} className="py-0.5 px-2 text-left font-black text-stone-900 border-r border-[#0f2e60]">{rankInClass}</td>
                  <td colSpan={1} className="py-0.5 px-1 text-center font-black text-[#0f2e60] uppercase border-r border-[#0f2e60]">Attendance</td>
                  <td colSpan={2} className="py-0.5 px-1 text-left border-r border-[#0f2e60]">
                    <span className="text-[#0f2e60] font-bold">Half Yearly:-</span> <span className="font-semibold text-stone-900">{attendanceHY}</span>
                  </td>
                  <td colSpan={3} className="py-0.5 px-1 text-left">
                    <span className="text-[#0f2e60] font-bold">Annual :-</span> <span className="font-semibold text-stone-900">{attendanceAnnual}</span>
                  </td>
                </tr>

                {/* Teacher's Remark Row (now rendered cleanly!) */}
                <tr className="h-[19px] bg-white">
                  <td className="py-0.5 px-1.5 text-[#0f2e60] uppercase border-r border-[#0f2e60] font-black">Teacher&apos;s Remark</td>
                  <td colSpan={10} className="py-0.5 px-2 text-left font-bold text-stone-900 uppercase">
                    {teacherRemark || '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 6. SIGNATURES */}
          <div className="pt-3 pb-1">
            <div className="grid grid-cols-4 gap-3 text-center">
              {["Class Teacher's", "Checker's", "Principal's", "Parent's/Guardian's"].map((who) => (
                <div key={who} className="flex flex-col items-center">
                  <div className="w-4/5 border-b border-dashed border-[#c01818] mb-1"></div>
                  <span className="text-[9.5px] font-black text-[#c01818] uppercase leading-tight">
                    {who}<br />Signature
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 7. DYNAMIC PROMOTION STATUS & GRADING SCALE KEY */}
          <div className="border-t border-[#0f2e60]/30 pt-1 space-y-1">
            <div className="font-black text-[#0f2e60] text-[10px] uppercase flex items-center gap-2">
              <span>{resultBanner.label}</span>
              <span className={`font-bold underline decoration-dotted ${resultBanner.tone === 'detained' ? 'text-red-700' : 'text-stone-900'}`}>
                {resultBanner.value || ''}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-3 items-start text-[8.5px] leading-tight">
              <div className="col-span-4 border border-[#0f2e60] overflow-hidden">
                <table className="w-full border-collapse text-center">
                  <thead>
                    <tr className="border-b border-[#0f2e60] bg-stone-50 font-black text-[#0f2e60]">
                      <th className="w-1/2 py-0.5 border-r border-[#0f2e60]">MARK</th>
                      <th className="w-1/2 py-0.5">GRADE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0f2e60]/60 font-semibold text-stone-800">
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">91-100</td><td className="py-0.5 font-bold text-[#0f2e60]">A1</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">81-90</td><td className="py-0.5 font-bold text-[#0f2e60]">A2</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">71-80</td><td className="py-0.5 font-bold text-[#0f2e60]">B1</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">61-70</td><td className="py-0.5 font-bold text-[#0f2e60]">B2</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">51-60</td><td className="py-0.5 font-bold text-[#0f2e60]">C1</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">41-50</td><td className="py-0.5 font-bold text-[#0f2e60]">C2</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">33-40</td><td className="py-0.5 font-bold text-[#0f2e60]">D</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">21-32</td><td className="py-0.5 font-bold text-amber-700">E1</td></tr>
                    <tr><td className="py-0.5 border-r border-[#0f2e60]">20 &amp; BELOW</td><td className="py-0.5 font-bold text-red-700">E2</td></tr>
                  </tbody>
                </table>
              </div>

              <div className="col-span-8 space-y-1 text-[#0f2e60]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="font-black uppercase tracking-wider text-left text-[9.5px]">
                      PROMOTION RULE &amp; ANTI-TAMPER VERIFICATION
                    </div>
                    <div className="space-y-0.5 text-stone-900 leading-[1.3] pl-1 font-medium text-[8.5px]">
                      <p>• The Passing Mark in each Subject is 33%</p>
                      <p>• Senior Wing students must pass in Hindi and all major subjects.</p>
                      <p className="font-bold text-[#0f2e60]">• Principal&apos;s decision with regard to promotion is final.</p>
                      {data.traceCode && (
                        <p className="font-mono text-[7.5px] text-stone-600 font-bold mt-1">
                          SECURITY TRACE: {data.traceCode} • Scan QR to verify authentic marks.
                        </p>
                      )}
                    </div>
                  </div>

                  {data.qrCodeDataUrl && (
                    <div className="shrink-0 flex flex-col items-center bg-white p-0.5 border border-[#0f2e60] rounded">
                      <img src={data.qrCodeDataUrl} alt="Security QR" className="w-11 h-11 object-contain block" />
                      <span className="text-[6px] font-mono font-bold text-[#0f2e60]">VERIFY</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[#0f2e60] text-[8.5px] font-bold uppercase tracking-wider pt-0.5 border-t border-dotted border-stone-300">
            <span>TOWN HALL PUBLIC HIGH SCHOOL</span>
            <span className="font-mono font-normal text-[7.5px] text-stone-500">
              {data.traceCode ? `TRACE: ${data.traceCode}` : "OFFICIAL PROGRESS RECORD"}
            </span>
            <span>GOVERNANCE LEDGER ACTIVE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
