import React from 'react';
import {
  convertScoreOrGradeToLetterGrade,
  formatReportCardResultBanner,
} from '@/lib/classHierarchy';
import { parseDualValue, formatDualValue } from '@/lib/dualGrade';

export interface PrePrimaryAssessmentRow {
  category: string;
  subMetric: string;
  term1?: string;
  term2?: string;
  term3?: string;
  term4?: string;
}

export interface PrePrimaryReportCardData {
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

  // Namespaced keys: "<Category> :: <SubMetric>" -> { term1, term2, term3, term4 }
  assessments?: Record<string, { term1?: string; term2?: string; term3?: string; term4?: string }>;

  attendance?: {
    term1?: string;
    term2?: string;
    term3?: string;
    term4?: string;
    total?: string;
  };
  teacherRemark?: string;
  resultStatus?: string;
  promotedToClass?: string;
  passedAndPromotedToClass?: string;
  schoolReopenOn?: string;
  traceCode?: string;
  qrCodeDataUrl?: string;
}

interface PrePrimaryReportCardProps {
  data: PrePrimaryReportCardData;
  className?: string;
}

// Predefined curriculum structure matching the exact Town Hall Pre-Primary template
export const PRE_PRIMARY_CURRICULUM = [
  {
    category: 'English',
    items: ['Reading / Recitation', 'Writing / Dictation', 'Written / Activity'],
  },
  {
    category: 'Hindi',
    items: ['Reading / Recitation', 'Writing / Dictation', 'Written / Activity'],
  },
  {
    category: 'Maths',
    items: ['Written', 'Activity', 'Numerical Concept'],
  },
  {
    category: 'Environmental Learning',
    items: ['Theme Knowledge', 'General Awareness', 'Conversation Skill', 'Activity'],
  },
  {
    category: 'Creative Development',
    items: ['Learning through Audio-Visual Aids', 'Freehand Drawing Colouring', 'Dance/Music'],
  },
  {
    category: 'Social Development',
    items: [
      'Courtesy and Politeness',
      'Friendliness',
      'Willingness to Learn/Regularity',
      'Awareness of personal Hygiene',
      'Eating Habits',
    ],
  },
  {
    category: 'Physical & motor Development',
    items: ['Gross Motor Development', 'Motor Development', 'Independence / Responsibility'],
  },
];

/** Builds a collision-free namespaced key for Pre-Primary sub-metrics. */
export function makePrePrimaryKey(category: string, item: string): string {
  return `${category} :: ${item}`;
}

function formatSingleStars(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (!upper || upper === '—' || upper === '-' || upper === '–') return '';

  if (upper === 'AB' || upper === 'ABSENT') return 'AB';
  if (upper === 'ML' || upper === 'LEAVE') return 'ML';
  if (upper === '****' || upper === '★★★★' || upper === '4' || upper === 'BEST') return '****';
  if (upper === '***' || upper === '★★★' || upper === '3' || upper === 'BETTER' || upper === 'VERY GOOD') return '***';
  if (upper === '**' || upper === '★★' || upper === '2' || upper === 'GOOD') return '**';
  if (upper === '*' || upper === '★' || upper === '1' || upper === 'SPECIAL ATTENTION' || upper === 'SPECIAL ATTENTION REQUIRED') return '*';

  // Numeric score conversion
  const num = parseFloat(upper);
  if (!isNaN(num)) {
    if (num >= 85) return '****';
    if (num >= 70) return '***';
    if (num >= 50) return '**';
    return '*';
  }

  // Letter grade conversion (handles A+, A, B+, B, C+, C, D, E, A1..E2 cleanly)
  const letter = convertScoreOrGradeToLetterGrade(upper);
  if (letter === 'A+') return '****';
  if (letter === 'A' || letter === 'B+') return '***';
  if (letter === 'B' || letter === 'C+') return '**';
  if (letter === 'C' || letter === 'D' || letter === 'E') return '*';

  return '*';
}

/**
 * Converts ANY score, letter grade, star rating, or dual slash-separated rating
 * (e.g. "**** / ***" or "A+ / B") strictly into stars (* / ** / *** / ****) or AB/ML.
 * Never prints literal "B+" or "E" on the printed Pre-Primary card.
 */
export function formatStars(grade?: string | number | null): string {
  if (grade === null || grade === undefined || grade === '') return '';
  const raw = String(grade).trim();
  if (!raw) return '';

  if (raw.includes('/')) {
    const [leftRaw, rightRaw] = parseDualValue(raw);
    const leftStars = leftRaw ? formatSingleStars(leftRaw) : '';
    const rightStars = rightRaw ? formatSingleStars(rightRaw) : '';
    return formatDualValue(leftStars, rightStars);
  }

  return formatSingleStars(raw);
}

export function PrePrimaryReportCard({ data, className = '' }: PrePrimaryReportCardProps) {
  const sessionYear = data.sessionYear || '2026-2027';
  const branch = data.branch || 'MAIN BRANCH';
  const aadhaarNo = data.aadhaarNo || '—';
  const schoolReopenOn = data.schoolReopenOn || '—';

  const resultBanner = formatReportCardResultBanner(
    data.resultStatus,
    data.promotedToClass ?? data.passedAndPromotedToClass,
    data.rawClassName || data.classAndSection
  );

  // Namespaced lookup first (prevents Hindi overwriting English & EVS overwriting Maths)
  const getGrade = (
    category: string,
    subMetric: string,
    term: 'term1' | 'term2' | 'term3' | 'term4'
  ): string => {
    if (!data.assessments) return '';
    const nsKey = makePrePrimaryKey(category, subMetric);
    const record =
      data.assessments[nsKey] ||
      data.assessments[subMetric] ||
      data.assessments[subMetric.toLowerCase()];
    if (!record) return '';
    return formatStars(record[term]);
  };

  return (
    <div
      className={`pre-primary-report-card-root bg-white text-black font-sans box-border relative mx-auto ${className}`}
      style={{
        width: '210mm',
        minHeight: '297mm',
        padding: '12mm 14mm',
        boxSizing: 'border-box',
        backgroundColor: '#ffffff',
        border: '3px solid #0f295b',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        color: '#000000',
        fontSize: '11px',
        lineHeight: '1.2',
      }}
    >
      <div>
        {/* 1. Header Section */}
        <div style={{ position: 'relative', textAlign: 'center', marginBottom: '10px' }}>
          <div
            style={{
              color: '#d32f2f',
              fontStyle: 'italic',
              fontFamily: 'Georgia, serif',
              fontSize: '13px',
              fontWeight: 'bold',
              marginBottom: '2px',
            }}
          >
            “A Tradition In Quality Education”
          </div>

          <div
            style={{
              position: 'absolute',
              left: '0px',
              top: '4px',
              width: '65px',
              height: '65px',
            }}
          >
            <img
              src="/thphslogo.jpeg"
              alt="School Crest"
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          </div>

          <h1
            style={{
              color: '#d32f2f',
              fontSize: '24px',
              fontWeight: '900',
              letterSpacing: '0.5px',
              margin: '2px 0 0 0',
              textTransform: 'uppercase',
              fontFamily: 'Arial, sans-serif',
            }}
          >
            TOWN HALL PUBLIC HIGH SCHOOL
          </h1>

          <h2
            style={{
              color: '#d32f2f',
              fontSize: '13px',
              fontWeight: '800',
              margin: '3px 0 0 0',
              letterSpacing: '0.5px',
              textTransform: 'uppercase',
            }}
          >
            PROGRESS REPORT- PRE - PRIMARY
          </h2>

          <div
            style={{
              fontSize: '12px',
              fontWeight: '800',
              color: '#000000',
              marginTop: '2px',
            }}
          >
            Session - {sessionYear}
          </div>
        </div>

        {/* 2. Student Demographics Table */}
        <div
          style={{
            border: '2px solid #0f295b',
            marginBottom: '10px',
            fontSize: '10.5px',
            fontWeight: '700',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              <tr style={{ borderBottom: '1.5px solid #0f295b' }}>
                <td style={{ width: '17%', padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  STUDENT&apos;S NAME
                </td>
                <td style={{ width: '43%', padding: '4px 6px', borderRight: '2px solid #0f295b', color: '#000000', fontWeight: '900', textTransform: 'uppercase' }}>
                  {data.studentName || '—'}
                </td>
                <td style={{ width: '18%', padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  CLASS &amp; SECTION
                </td>
                <td style={{ width: '22%', padding: '4px 6px', color: '#000000', fontWeight: '900', textTransform: 'uppercase' }}>
                  {data.classAndSection || '—'}
                </td>
              </tr>
              <tr style={{ borderBottom: '1.5px solid #0f295b' }}>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  DATE OF BIRTH
                </td>
                <td style={{ padding: '4px 6px', borderRight: '2px solid #0f295b', color: '#000000', fontWeight: '800' }}>
                  {data.dateOfBirth || '—'}
                </td>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  S.R NUMBER
                </td>
                <td style={{ padding: '4px 6px', color: '#000000', fontWeight: '900' }}>
                  {data.srNumber}
                </td>
              </tr>
              <tr style={{ borderBottom: '1.5px solid #0f295b' }}>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  FATHER&apos;S NAME
                </td>
                <td style={{ padding: '4px 6px', borderRight: '2px solid #0f295b', color: '#000000', fontWeight: '800', textTransform: 'uppercase' }}>
                  {data.fatherName || '—'}
                </td>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  CONTACT NO.
                </td>
                <td style={{ padding: '4px 6px', color: '#000000', fontWeight: '800' }}>
                  {data.contactNo || '—'}
                </td>
              </tr>
              <tr style={{ borderBottom: '1.5px solid #0f295b' }}>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  MOTHER&apos;S NAME
                </td>
                <td style={{ padding: '4px 6px', borderRight: '2px solid #0f295b', color: '#000000', fontWeight: '800', textTransform: 'uppercase' }}>
                  {data.motherName || '—'}
                </td>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  BRANCH
                </td>
                <td style={{ padding: '4px 6px', color: '#000000', fontWeight: '800', textTransform: 'uppercase' }}>
                  {branch}
                </td>
              </tr>
              <tr>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  ADDRESS
                </td>
                <td style={{ padding: '4px 6px', borderRight: '2px solid #0f295b', color: '#000000', fontWeight: '800', textTransform: 'uppercase' }}>
                  {data.address || '—'}
                </td>
                <td style={{ padding: '4px 6px', borderRight: '1.5px solid #0f295b', color: '#0f295b', fontWeight: '800' }}>
                  AADHAAR NO.
                </td>
                <td style={{ padding: '4px 6px', color: '#000000', fontWeight: '800' }}>
                  {aadhaarNo}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 3. Main Assessment Grid */}
        <div
          style={{
            border: '2px solid #0f295b',
            marginBottom: '10px',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ backgroundColor: '#ffffff', borderBottom: '2px solid #0f295b' }}>
                <th
                  colSpan={2}
                  style={{
                    padding: '6px 8px',
                    color: '#d32f2f',
                    fontSize: '12px',
                    fontWeight: '900',
                    textAlign: 'center',
                    borderRight: '2px solid #0f295b',
                    letterSpacing: '0.5px',
                  }}
                >
                  SUBJECT
                </th>
                <th style={{ width: '12%', padding: '6px 4px', color: '#d32f2f', fontSize: '13px', fontWeight: '900', textAlign: 'center', borderRight: '1.5px solid #0f295b' }}>I</th>
                <th style={{ width: '12%', padding: '6px 4px', color: '#d32f2f', fontSize: '13px', fontWeight: '900', textAlign: 'center', borderRight: '1.5px solid #0f295b' }}>II</th>
                <th style={{ width: '12%', padding: '6px 4px', color: '#d32f2f', fontSize: '13px', fontWeight: '900', textAlign: 'center', borderRight: '1.5px solid #0f295b' }}>III</th>
                <th style={{ width: '12%', padding: '6px 4px', color: '#d32f2f', fontSize: '13px', fontWeight: '900', textAlign: 'center' }}>IV</th>
              </tr>
            </thead>
            <tbody>
              {PRE_PRIMARY_CURRICULUM.map((group, groupIdx) => (
                <React.Fragment key={group.category}>
                  {group.items.map((item, itemIdx) => {
                    const isLastInGroup = itemIdx === group.items.length - 1;
                    const isLastOverall =
                      groupIdx === PRE_PRIMARY_CURRICULUM.length - 1 && isLastInGroup;

                    return (
                      <tr
                        key={makePrePrimaryKey(group.category, item)}
                        style={{
                          borderBottom: isLastOverall ? 'none' : isLastInGroup ? '2px solid #0f295b' : '1px solid #0f295b',
                        }}
                      >
                        {itemIdx === 0 && (
                          <td
                            rowSpan={group.items.length}
                            style={{
                              width: '26%',
                              padding: '4px 6px',
                              fontWeight: '900',
                              color: '#0f295b',
                              verticalAlign: 'middle',
                              borderRight: '1.5px solid #0f295b',
                              fontSize: '10.5px',
                              lineHeight: '1.15',
                            }}
                          >
                            {group.category}
                          </td>
                        )}

                        <td
                          style={{
                            width: '26%',
                            padding: '3.5px 6px',
                            fontWeight: '700',
                            color: '#0f295b',
                            borderRight: '2px solid #0f295b',
                            fontSize: '10px',
                            lineHeight: '1.15',
                          }}
                        >
                          {item}
                        </td>

                        {(['term1', 'term2', 'term3', 'term4'] as const).map((term, tIdx) => {
                          const cellVal = getGrade(group.category, item, term);
                          const isDualCell = cellVal.includes('/');
                          return (
                            <td
                              key={term}
                              style={{
                                padding: isDualCell ? '2px 2px' : '2px 4px',
                                textAlign: 'center',
                                fontWeight: '900',
                                color: '#d32f2f',
                                fontSize: isDualCell ? '9.5px' : '12px',
                                letterSpacing: isDualCell ? '0px' : '1px',
                                whiteSpace: 'nowrap',
                                borderRight: tIdx < 3 ? '1.5px solid #0f295b' : undefined,
                              }}
                            >
                              {cellVal}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {/* 4. Bottom Summary Rows (Attendance, Remarks, Dynamic Result Status) */}
        <div
          style={{
            border: '2px solid #0f295b',
            marginBottom: '16px',
            fontSize: '10.5px',
            fontWeight: '800',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              borderBottom: '1.5px solid #0f295b',
              padding: '4px 8px',
              color: '#0f295b',
            }}
          >
            <span style={{ width: '130px', fontWeight: '900' }}>Attendance :-</span>
            <span style={{ color: '#000000', fontWeight: '800' }}>
              {data.attendance?.total ||
                (data.attendance?.term1
                  ? `I: ${data.attendance.term1} | II: ${data.attendance.term2 || '—'} | III: ${data.attendance.term3 || '—'} | IV: ${data.attendance.term4 || '—'}`
                  : '—')}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              borderBottom: '1.5px solid #0f295b',
              minHeight: '26px',
              color: '#0f295b',
            }}
          >
            <span
              style={{
                width: '180px',
                padding: '4px 8px',
                borderRight: '1.5px solid #0f295b',
                fontWeight: '900',
              }}
            >
              Teacher&apos;s Remark
            </span>
            <span
              style={{
                flex: 1,
                padding: '4px 8px',
                color: '#000000',
                fontWeight: '800',
                textTransform: 'uppercase',
              }}
            >
              {data.teacherRemark || '—'}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '4px 8px',
              color: '#0f295b',
            }}
          >
            <span style={{ width: '220px', fontWeight: '900' }}>{resultBanner.label}</span>
            <span
              style={{
                color: resultBanner.tone === 'detained' ? '#b91c1c' : '#000000',
                fontWeight: '900',
                textTransform: 'uppercase',
              }}
            >
              {resultBanner.value || ''}
            </span>
          </div>
        </div>

        {/* 5. Signatures Row */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            margin: '18px 0 10px 0',
            textAlign: 'center',
            fontSize: '10.5px',
          }}
        >
          <div style={{ flex: 1, padding: '0 4px' }}>
            <div style={{ borderBottom: '1.5px dashed #d32f2f', height: '24px', marginBottom: '4px' }} />
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Class Teacher&apos;s</div>
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Signature</div>
          </div>
          <div style={{ flex: 1, padding: '0 4px' }}>
            <div style={{ borderBottom: '1.5px dashed #d32f2f', height: '24px', marginBottom: '4px' }} />
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Checker&apos;s</div>
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Signature</div>
          </div>
          <div style={{ flex: 1, padding: '0 4px' }}>
            <div style={{ borderBottom: '1.5px dashed #d32f2f', height: '24px', marginBottom: '4px' }} />
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Principal&apos;s</div>
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Signature</div>
          </div>
          <div style={{ flex: 1, padding: '0 4px' }}>
            <div style={{ borderBottom: '1.5px dashed #d32f2f', height: '24px', marginBottom: '4px' }} />
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Parent&apos;s/Guardian&apos;s</div>
            <div style={{ color: '#d32f2f', fontWeight: '900' }}>Signature</div>
          </div>
        </div>

        {/* School Reopen Line */}
        <div
          style={{
            color: '#0f295b',
            fontWeight: '900',
            fontSize: '10.5px',
            marginBottom: '10px',
          }}
        >
          SCHOOL REOPEN ON:- <span style={{ color: '#000000', fontWeight: '800' }}>{schoolReopenOn}</span>
        </div>

        {/* 6. Indication Legend / Grade Key */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1.5px solid #0f295b',
            borderBottom: '1.5px solid #0f295b',
            padding: '6px 4px',
            fontSize: '10px',
            fontWeight: '900',
          }}
        >
          <div style={{ color: '#d32f2f', fontWeight: '900', width: '90px' }}>INDICATION:-</div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ color: '#d32f2f', fontSize: '12px', letterSpacing: '1.5px' }}>****</div>
            <div style={{ color: '#000000', fontWeight: '900', fontSize: '9.5px' }}>BEST</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ color: '#d32f2f', fontSize: '12px', letterSpacing: '1.5px' }}>***</div>
            <div style={{ color: '#000000', fontWeight: '900', fontSize: '9.5px' }}>BETTER</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ color: '#d32f2f', fontSize: '12px', letterSpacing: '1.5px' }}>**</div>
            <div style={{ color: '#000000', fontWeight: '900', fontSize: '9.5px' }}>GOOD</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ color: '#d32f2f', fontSize: '12px' }}>*</div>
            <div style={{ color: '#d32f2f', fontWeight: '900', fontSize: '9.5px' }}>
              SPECIAL ATTENTION REQUIRED
            </div>
          </div>
        </div>
      </div>

      {/* 7. Bottom School Title & Anti-Tamper Verification Footer */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: '6px',
          paddingTop: '4px',
          borderTop: '1px dotted #ccc',
        }}
      >
        <div style={{ textAlign: 'left' }}>
          <div style={{ fontWeight: '900', fontSize: '10px', color: '#000000', letterSpacing: '0.5px' }}>
            TOWN HALL PUBLIC HIGH SCHOOL
          </div>
          {data.traceCode && (
            <div style={{ fontSize: '7.5px', fontFamily: 'monospace', color: '#555' }}>
              SECURITY TRACE: <strong>{data.traceCode}</strong> • Scan QR to verify authentic marks
            </div>
          )}
        </div>

        {data.qrCodeDataUrl && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              backgroundColor: '#fff',
              padding: '2px',
              border: '1px solid #000',
              borderRadius: '2px',
            }}
          >
            <img
              src={data.qrCodeDataUrl}
              alt="Security QR"
              style={{ width: '40px', height: '40px', display: 'block' }}
            />
            <span style={{ fontSize: '5.5px', fontFamily: 'monospace', fontWeight: 'bold' }}>
              VERIFY
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
