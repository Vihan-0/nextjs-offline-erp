import React from 'react';
import {
  evaluateMarkForAggregate,
  formatReportCardResultBanner,
} from '@/lib/classHierarchy';

export type ReportCardLevel = 'upper-primary' | 'junior';

export interface SubjectMarksRecord {
  ut1?: number | string;
  halfYearly?: number | string;
  ut2?: number | string;
  annual?: number | string;
}

export interface ActivityGradeRecord {
  halfYearly?: string;
  annual?: string;
}

export interface MidLevelsReportCardData {
  level: ReportCardLevel;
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

  subjectMarks?: Record<string, SubjectMarksRecord>;
  grades?: Record<string, ActivityGradeRecord>;

  rankInClass?: string;
  attendanceHalfYearly?: string;
  attendanceAnnual?: string;
  teacherRemark?: string;
  resultStatus?: string;
  promotedToClass?: string;
  passedAndPromotedToClass?: string;
  schoolReopenOn?: string;
  traceCode?: string;
  qrCodeDataUrl?: string;
}

export interface MidLevelsReportCardProps {
  data: MidLevelsReportCardData;
  className?: string;
  isEditable?: boolean;
  onMarkChange?: (subject: string, field: "ut1" | "halfYearly" | "ut2" | "annual", value: string) => void;
  onMarkBlur?: (subject: string, field: "ut1" | "halfYearly" | "ut2" | "annual", value: string) => void;
  onGradeChange?: (activity: string, field: "halfYearly" | "annual", value: string) => void;
}

export const UPPER_PRIMARY_SUBJECTS: string[] = [
  'English Lit.',
  'English Lang.',
  'Hindi Lit.',
  'Hindi Lang.',
  'Mathematics',
  'Science',
  'History & Civics',
  'Geography',
  'Computer',
  'G.Knowledge',
  'Sanskrit',
];

export const JUNIOR_SUBJECTS: string[] = [
  'English Lit.',
  'English Lang.',
  'Hindi Lit.',
  'Hindi Lang.',
  'Mathematics- I',
  'Mathematics- II',
  'Physics',
  'Chemistry',
  'Biology',
  'History & Civics',
  'Geography',
  'Computer',
  'G.Knowledge',
  'Sanskrit',
];

export const CO_SCHOLASTIC_ACTIVITIES = [
  'READING/RECITATION',
  'DICTATION/WRITING',
  'ART & CRAFT',
  'MORAL SCIENCE',
  'PHYSICAL EDUCATION',
  'ATTENDANCE',
] as const;

export const MID_LEVEL_GRADE_OPTIONS = ['', 'A+', 'A', 'B', 'C'] as const;

export function MidLevelsReportCard({
  data,
  className = '',
  isEditable = false,
  onMarkChange,
  onMarkBlur,
  onGradeChange,
}: MidLevelsReportCardProps) {
  const isJunior = data.level === 'junior';
  const subjects = isJunior ? JUNIOR_SUBJECTS : UPPER_PRIMARY_SUBJECTS;
  const sessionYear = data.sessionYear || '2026-2027';
  const branch = data.branch || 'MAIN BRANCH';
  const aadhaarNo = data.aadhaarNo || '—';
  const teacherRemark = data.teacherRemark || '—';
  const rankInClass = data.rankInClass || '—';
  const attendanceHY = data.attendanceHalfYearly || '—';
  const attendanceAnnual = data.attendanceAnnual || '—';
  const schoolReopenOn = data.schoolReopenOn || '—';

  const resultBanner = formatReportCardResultBanner(
    data.resultStatus,
    data.promotedToClass ?? data.passedAndPromotedToClass,
    data.rawClassName || data.classAndSection
  );

  const renderGradeCell = (activity: string, term: 'halfYearly' | 'annual') => {
    const val = data.grades?.[activity]?.[term] || '';
    if (!isEditable) return val || '—';
    return (
      <select
        value={val}
        onChange={(e) => onGradeChange?.(activity, term, e.target.value)}
        className="w-full text-center py-0 px-0.5 bg-indigo-50/60 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 outline-none text-[9.5px] print:border-none print:bg-transparent print:appearance-none cursor-pointer"
      >
        {MID_LEVEL_GRADE_OPTIONS.map((g) => (
          <option key={g} value={g}>
            {g || '—'}
          </option>
        ))}
      </select>
    );
  };

  // Math Calculations Engine with strict AB/0 denominator integrity
  let sumUT1 = 0;
  let maxUT1 = 0;
  let sumHY = 0;
  let maxHY = 0;
  let sumAggA = 0;
  let sumUT2 = 0;
  let maxUT2 = 0;
  let sumAnnual = 0;
  let maxAnnual = 0;
  let sumAggB = 0;
  let sumGrandTotal = 0;
  let totalMaxMarksEntered = 0;
  let totalMarksObtainedEntered = 0;

  const subjectRows = subjects.map((subj) => {
    const record = data.subjectMarks?.[subj] || {};
    const eUt1 = evaluateMarkForAggregate(record.ut1, undefined, 30);
    const eHy = evaluateMarkForAggregate(record.halfYearly, undefined, 70);
    const eUt2 = evaluateMarkForAggregate(record.ut2, undefined, 30);
    const eAnn = evaluateMarkForAggregate(record.annual, undefined, 70);

    let aggA: number | null = null;
    if (eUt1.counted || eHy.counted) {
      aggA = Math.round(((eUt1.counted ? eUt1.obtained : 0) + (eHy.counted ? eHy.obtained : 0)) * 10) / 10;
      sumAggA += aggA;
    }

    let aggB: number | null = null;
    if (eUt2.counted || eAnn.counted) {
      aggB = Math.round(((eUt2.counted ? eUt2.obtained : 0) + (eAnn.counted ? eAnn.obtained : 0)) * 10) / 10;
      sumAggB += aggB;
    }

    let grandTotal: number | null = null;
    if (aggA !== null || aggB !== null) {
      grandTotal = Math.round(((aggA ?? 0) + (aggB ?? 0)) * 10) / 10;
      sumGrandTotal += grandTotal;
    }

    if (eUt1.counted) {
      sumUT1 += eUt1.obtained;
      maxUT1 += eUt1.max;
      totalMarksObtainedEntered += eUt1.obtained;
      totalMaxMarksEntered += eUt1.max;
    }
    if (eHy.counted) {
      sumHY += eHy.obtained;
      maxHY += eHy.max;
      totalMarksObtainedEntered += eHy.obtained;
      totalMaxMarksEntered += eHy.max;
    }
    if (eUt2.counted) {
      sumUT2 += eUt2.obtained;
      maxUT2 += eUt2.max;
      totalMarksObtainedEntered += eUt2.obtained;
      totalMaxMarksEntered += eUt2.max;
    }
    if (eAnn.counted) {
      sumAnnual += eAnn.obtained;
      maxAnnual += eAnn.max;
      totalMarksObtainedEntered += eAnn.obtained;
      totalMaxMarksEntered += eAnn.max;
    }

    return {
      name: subj,
      ut1: record.ut1 ?? '',
      halfYearly: record.halfYearly ?? '',
      aggA: aggA !== null ? aggA : '',
      ut2: record.ut2 ?? '',
      annual: record.annual ?? '',
      aggB: aggB !== null ? aggB : '',
      grandTotal: grandTotal !== null ? grandTotal : '',
    };
  });

  const round1 = (n: number) => Math.round(n * 10) / 10;
  const overallPercentage =
    totalMaxMarksEntered > 0
      ? ((totalMarksObtainedEntered / totalMaxMarksEntered) * 100).toFixed(1)
      : '—';

  const ut1Percentage = maxUT1 > 0 ? ((sumUT1 / maxUT1) * 100).toFixed(1) + '%' : '';
  const hyPercentage = maxHY > 0 ? ((sumHY / maxHY) * 100).toFixed(1) + '%' : '';
  const maxPossibleAggA = maxUT1 + maxHY;
  const aggAPercentage = maxPossibleAggA > 0 ? ((sumAggA / maxPossibleAggA) * 100).toFixed(1) + '%' : '';

  const ut2Percentage = maxUT2 > 0 ? ((sumUT2 / maxUT2) * 100).toFixed(1) + '%' : '';
  const annualPercentage = maxAnnual > 0 ? ((sumAnnual / maxAnnual) * 100).toFixed(1) + '%' : '';
  const maxPossibleAggB = maxUT2 + maxAnnual;
  const aggBPercentage = maxPossibleAggB > 0 ? ((sumAggB / maxPossibleAggB) * 100).toFixed(1) + '%' : '';

  const grandTotalPercentage = overallPercentage !== '—' ? `${overallPercentage}%` : '';

  return (
    <div
      className={`mid-levels-report-card-root bg-white text-stone-900 mx-auto select-none print:m-0 print:p-0 ${className}`}
      style={{
        width: '210mm',
        minHeight: '297mm',
        boxSizing: 'border-box',
        fontFamily: "'Calibri', 'Arial', sans-serif",
      }}
    >
      <div className="p-3 bg-white h-full flex flex-col justify-between">
        <div className="border-[2.5px] border-[#0f2e60] p-2 flex flex-col justify-between h-full space-y-1 text-[10.5px] leading-tight">
          {/* 1. TOP HEADER */}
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
                {isJunior ? 'PROGRESS REPORT- JUNIOR' : 'PROGRESS REPORT- UPPER PRIMARY'}
              </h2>
              <p className="text-[11px] font-bold text-[#0f2e60] mt-0.5">
                Session – {sessionYear}
              </p>
            </div>
          </div>

          {/* 2. STUDENT INFO TABLE */}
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

          {/* 3. ACADEMIC MARKS TABLE */}
          <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
            <table className="w-full border-collapse text-center">
              <thead>
                <tr className="border-b border-[#0f2e60] bg-stone-50 font-black text-[#c01818] leading-tight">
                  <th className="w-[23%] py-1 px-1.5 text-left border-r border-[#0f2e60] uppercase tracking-wide">SUBJECT</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">UNIT TEST-1<br />MM:30</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">HALF YEARLY<br />EXAM MM:70</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">AGGREGATE-<br />A-100</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">UNIT TEST-2<br />MM:30</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">ANNUAL<br />MM:70</th>
                  <th className="w-[11%] py-1 px-1 border-r border-[#0f2e60] uppercase text-[9.5px]">AGGREGATE-<br />B-100</th>
                  <th className="w-[11%] py-1 px-1 uppercase text-[9.5px]">GRAND<br />TOTAL-200</th>
                </tr>
              </thead>
              <tbody>
                {subjectRows.map((row) => (
                  <tr key={row.name} className={`border-b border-[#0f2e60] ${isJunior ? 'h-[16.5px]' : 'h-[19px]'}`}>
                    <td className="py-0 px-2 text-left font-bold text-stone-900 border-r border-[#0f2e60] whitespace-nowrap">{row.name}</td>
                    <td className="py-0 px-0.5 font-semibold text-stone-800 border-r border-[#0f2e60]">
                      {isEditable ? (
                        <input
                          type="text"
                          value={row.ut1 ?? ''}
                          onChange={(e) => onMarkChange?.(row.name, 'ut1', e.target.value)}
                          onBlur={(e) => onMarkBlur?.(row.name, 'ut1', e.target.value)}
                          className="w-full h-full text-center py-0 px-0.5 bg-indigo-50/40 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 outline-none text-[10px] print:border-none print:bg-transparent print:p-0"
                          placeholder="—"
                        />
                      ) : row.ut1}
                    </td>
                    <td className="py-0 px-0.5 font-semibold text-stone-800 border-r border-[#0f2e60]">
                      {isEditable ? (
                        <input
                          type="text"
                          value={row.halfYearly ?? ''}
                          onChange={(e) => onMarkChange?.(row.name, 'halfYearly', e.target.value)}
                          onBlur={(e) => onMarkBlur?.(row.name, 'halfYearly', e.target.value)}
                          className="w-full h-full text-center py-0 px-0.5 bg-indigo-50/40 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 outline-none text-[10px] print:border-none print:bg-transparent print:p-0"
                          placeholder="—"
                        />
                      ) : row.halfYearly}
                    </td>
                    <td className="py-0 px-1 font-bold text-[#0f2e60] bg-blue-50/30 border-r border-[#0f2e60]">{row.aggA}</td>
                    <td className="py-0 px-0.5 font-semibold text-stone-800 border-r border-[#0f2e60]">
                      {isEditable ? (
                        <input
                          type="text"
                          value={row.ut2 ?? ''}
                          onChange={(e) => onMarkChange?.(row.name, 'ut2', e.target.value)}
                          onBlur={(e) => onMarkBlur?.(row.name, 'ut2', e.target.value)}
                          className="w-full h-full text-center py-0 px-0.5 bg-indigo-50/40 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 outline-none text-[10px] print:border-none print:bg-transparent print:p-0"
                          placeholder="—"
                        />
                      ) : row.ut2}
                    </td>
                    <td className="py-0 px-0.5 font-semibold text-stone-800 border-r border-[#0f2e60]">
                      {isEditable ? (
                        <input
                          type="text"
                          value={row.annual ?? ''}
                          onChange={(e) => onMarkChange?.(row.name, 'annual', e.target.value)}
                          onBlur={(e) => onMarkBlur?.(row.name, 'annual', e.target.value)}
                          className="w-full h-full text-center py-0 px-0.5 bg-indigo-50/40 border border-indigo-200 rounded font-bold text-stone-900 focus:bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 outline-none text-[10px] print:border-none print:bg-transparent print:p-0"
                          placeholder="—"
                        />
                      ) : row.annual}
                    </td>
                    <td className="py-0 px-1 font-bold text-[#0f2e60] bg-blue-50/30 border-r border-[#0f2e60]">{row.aggB}</td>
                    <td className="py-0 px-1 font-black text-stone-900 bg-stone-50/50">{row.grandTotal}</td>
                  </tr>
                ))}

                {/* Total Row */}
                <tr className="border-b border-[#0f2e60] font-bold text-stone-900 bg-stone-100/70 h-[19px]">
                  <td className="py-0.5 px-2 text-left text-[#0f2e60] font-black border-r border-[#0f2e60] uppercase">Total</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxUT1 > 0 ? round1(sumUT1) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxHY > 0 ? round1(sumHY) : ''}</td>
                  <td className="py-0.5 px-1 font-black text-[#0f2e60] border-r border-[#0f2e60]">{maxPossibleAggA > 0 ? round1(sumAggA) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxUT2 > 0 ? round1(sumUT2) : ''}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60]">{maxAnnual > 0 ? round1(sumAnnual) : ''}</td>
                  <td className="py-0.5 px-1 font-black text-[#0f2e60] border-r border-[#0f2e60]">{maxPossibleAggB > 0 ? round1(sumAggB) : ''}</td>
                  <td className="py-0.5 px-1 font-black text-[#c01818]">{totalMaxMarksEntered > 0 ? round1(sumGrandTotal) : ''}</td>
                </tr>

                {/* Percentage Row */}
                <tr className="border-b border-[#0f2e60] font-bold text-stone-800 bg-stone-50/80 h-[19px]">
                  <td className="py-0.5 px-2 text-left text-[#0f2e60] font-black border-r border-[#0f2e60] uppercase">Percentage</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{ut1Percentage}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{hyPercentage}</td>
                  <td className="py-0.5 px-1 font-bold text-[#0f2e60] border-r border-[#0f2e60] text-[9px]">{aggAPercentage}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{ut2Percentage}</td>
                  <td className="py-0.5 px-1 border-r border-[#0f2e60] text-[9px]">{annualPercentage}</td>
                  <td className="py-0.5 px-1 font-bold text-[#0f2e60] border-r border-[#0f2e60] text-[9px]">{aggBPercentage}</td>
                  <td className="py-0.5 px-1 font-black text-[#c01818] text-[9.5px]">{grandTotalPercentage}</td>
                </tr>

                {/* Rank in Class Row */}
                <tr className="border-b border-[#0f2e60] font-bold text-[#0f2e60] bg-white h-[19px]">
                  <td className="py-0.5 px-2 text-left uppercase border-r border-[#0f2e60] font-black">Rank in Class:-</td>
                  <td colSpan={7} className="py-0.5 px-3 text-left font-black text-stone-900">{rankInClass}</td>
                </tr>

                {/* Attendance Row */}
                <tr className="font-bold text-stone-900 bg-white h-[19px]">
                  <td className="py-0.5 px-2 text-left text-[#0f2e60] uppercase border-r border-[#0f2e60] font-black">Attendance :-</td>
                  <td colSpan={3} className="py-0.5 px-2 text-left border-r border-[#0f2e60]">
                    <span className="text-[#0f2e60] font-bold">Half Yearly-</span> <span className="font-semibold">{attendanceHY}</span>
                  </td>
                  <td colSpan={4} className="py-0.5 px-2 text-left">
                    <span className="text-[#0f2e60] font-bold">Annual-</span> <span className="font-semibold">{attendanceAnnual}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 4. GRADES SECTION */}
          <div className="space-y-0.5">
            <h3 className="text-center font-black text-[#c01818] tracking-wider text-[11px] uppercase">GRADES :-</h3>
            <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-[#0f2e60] bg-stone-50/70 font-black text-[#c01818] text-[9.5px] text-center">
                    <th className="w-[24%] py-0.5 px-1.5 text-left border-r border-[#0f2e60]"></th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">HALF YEARLY</th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">ANNUAL</th>
                    <th className="w-[24%] py-0.5 px-1.5 text-left border-r border-[#0f2e60]"></th>
                    <th className="w-[13%] py-0.5 px-1 border-r border-[#0f2e60] uppercase">HALF YEARLY</th>
                    <th className="w-[13%] py-0.5 px-1 uppercase">ANNUAL</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">READING/RECITATION</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('READING/RECITATION', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('READING/RECITATION', 'annual')}</td>
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">MORAL SCIENCE</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('MORAL SCIENCE', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60]">{renderGradeCell('MORAL SCIENCE', 'annual')}</td>
                  </tr>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">DICTATION/WRITING</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('DICTATION/WRITING', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('DICTATION/WRITING', 'annual')}</td>
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">PHYSICAL EDUCATION</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('PHYSICAL EDUCATION', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60]">{renderGradeCell('PHYSICAL EDUCATION', 'annual')}</td>
                  </tr>
                  <tr className="border-b border-[#0f2e60] h-[18px]">
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">ART &amp; CRAFT</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('ART & CRAFT', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('ART & CRAFT', 'annual')}</td>
                    <td className="py-0.5 px-1.5 font-bold text-stone-900 uppercase border-r border-[#0f2e60]">ATTENDANCE</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60] border-r border-[#0f2e60]">{renderGradeCell('ATTENDANCE', 'halfYearly')}</td>
                    <td className="py-0.5 px-1 text-center font-bold text-[#0f2e60]">{renderGradeCell('ATTENDANCE', 'annual')}</td>
                  </tr>
                  <tr className="h-[20px]">
                    <td className="py-0.5 px-1.5 font-bold text-[#0f2e60] uppercase border-r border-[#0f2e60] whitespace-nowrap bg-stone-50/50">Teacher&apos;s Remark</td>
                    <td colSpan={5} className="py-0.5 px-2 text-stone-900 font-bold uppercase text-[9.5px]">{teacherRemark}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. SIGNATURES */}
          <div className="pt-4 pb-1">
            <div className="grid grid-cols-4 gap-3 text-center">
              {["Class Teacher's", "Checker's", "Principal's", "Parent's/Guardian's"].map((who) => (
                <div key={who} className="flex flex-col items-center">
                  <div className="w-4/5 border-b border-dashed border-[#c01818] mb-1"></div>
                  <span className="text-[10px] font-black text-[#c01818] uppercase leading-tight">
                    {who}<br />Signature
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 6. INDICATION KEY (Corrected Grade Scale: Best A+, Better A, Good B, Special Attention C) */}
          <div className="text-[9.5px] leading-[1.3] text-[#0f2e60] font-medium border-t border-[#0f2e60]/20 pt-1">
            <div className="font-black text-[#0f2e60] mb-0.5 tracking-wide">INDICATION :-</div>
            <div className="space-y-0.5 pl-1">
              <div className="flex items-start gap-1">
                <span className="font-bold shrink-0">1-</span>
                <div><span className="font-bold text-[#0f2e60]">Rank :</span> Denotes the Child&apos;s Position in class ( R )</div>
              </div>
              <div className="flex items-start gap-1">
                <span className="font-bold shrink-0">2-</span>
                <div><span className="font-bold text-[#0f2e60]">Position :</span> Position is awarded only to students who score 60% or above in every subject.</div>
              </div>
              <div className="flex items-start gap-1">
                <span className="font-bold shrink-0">3-</span>
                <div>
                  <span className="font-bold text-[#0f2e60]">Merit :</span> 85% and above (Denoted by*): &nbsp;&nbsp;
                  <span className="font-semibold text-stone-800">I- 75% to 84%</span> &nbsp;&nbsp;
                  <span className="font-semibold text-stone-800">II- 65% to 74%</span> &nbsp;&nbsp;
                  <span className="font-semibold text-stone-800">III- 60% to 64%</span>
                </div>
              </div>
              <div className="flex items-start gap-1">
                <span className="font-bold shrink-0">4-</span>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-0.5">
                  <span className="font-bold text-[#0f2e60]">Grades :</span>
                  <span>Best <strong>( A+ )</strong></span>
                  <span>Better <strong>( A )</strong></span>
                  <span>Good <strong>( B )</strong></span>
                  <span>Special attention <strong>( C )</strong></span>
                </div>
              </div>
            </div>
          </div>

          {/* 7. DYNAMIC PROMOTION / RESULT & VERIFICATION FOOTER */}
          <div className="border border-[#0f2e60] overflow-hidden text-[10px]">
            <div className="grid grid-cols-2 divide-x divide-[#0f2e60]">
              <div className="py-1 px-2 font-bold flex items-center">
                <span className="text-[#c01818] font-black mr-2">{resultBanner.label}</span>
                <span className={`font-bold uppercase ${resultBanner.tone === 'detained' ? 'text-red-700' : 'text-stone-900'}`}>
                  {resultBanner.value || ''}
                </span>
              </div>
              <div className="py-1 px-2 font-bold flex items-center justify-between">
                <div className="flex items-center">
                  <span className="text-[#c01818] font-black mr-2">School Reopen on</span>
                  <span className="text-stone-900 font-bold">{schoolReopenOn}</span>
                </div>
                {data.traceCode && (
                  <span className="font-mono text-[7px] text-stone-500 font-bold">TRACE: {data.traceCode}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[#0f2e60] text-[9px] font-bold uppercase tracking-wider pt-0.5 border-t border-dotted border-stone-300">
            <span>TOWN HALL PUBLIC HIGH SCHOOL</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-normal text-[7.5px] text-stone-500">
                {data.traceCode ? `SECURITY TRACE: ${data.traceCode}` : "OFFICIAL PROGRESS RECORD"}
              </span>
              {data.qrCodeDataUrl && (
                <img src={data.qrCodeDataUrl} alt="QR" className="w-7 h-7 object-contain inline-block border border-[#0f2e60] p-0.5 bg-white" />
              )}
            </div>
            <span>VERIFIED LEDGER</span>
          </div>
        </div>
      </div>
    </div>
  );
}
