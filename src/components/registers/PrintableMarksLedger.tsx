import React from "react";
import {
  type RawStudentData,
  type MaxMarksConfig,
  FORMAT_A_SUBJECTS,
  FORMAT_B_SUBJECTS,
  FORMAT_C_SUBJECTS,
  calculateGradeFromPercentage,
} from "./AccumulativeRegisterGrid";
import {
  convertScoreOrGradeToLetterGrade,
  evaluateMarkForAggregate,
} from "@/lib/classHierarchy";

interface PrintableMarksLedgerProps {
  selectedClass: string;
  selectedSessionYear: string;
  selectedTerm: string;
  activeFormat: string;
  maxMarksConfig: MaxMarksConfig;
  students: RawStudentData[];
  gridData: Record<string, any>;
}

function getTermMax(term: string, cfg: MaxMarksConfig): number {
  const isUT = term.includes("Unit") || term.includes("UT");
  const isHY = term.includes("Half") || term.includes("HY");
  if (isUT) return term.includes("2") ? cfg.ut2Max : cfg.ut1Max;
  if (isHY) return cfg.halfYearlyMax;
  return cfg.annualMax;
}

function getSubjectMaxForFormatC(subjKey: string, termMax: number): number {
  if (subjKey === "Mathematics- I" || subjKey === "Mathematics- II") {
    return Math.max(1, Math.round(termMax / 2));
  }
  if (subjKey === "Physics" || subjKey === "Chemistry" || subjKey === "Biology") {
    return Math.max(1, Math.round(termMax / 3));
  }
  return termMax;
}

export function PrintableMarksLedger({
  selectedClass,
  selectedSessionYear,
  selectedTerm,
  activeFormat,
  maxMarksConfig,
  students,
  gridData,
}: PrintableMarksLedgerProps) {
  const isAllTermsA = activeFormat === "A" && selectedTerm === "All Terms";
  const isAllTermsBC = activeFormat !== "A" && selectedTerm === "All Terms (Consolidated)";

  const termsToPrintA = isAllTermsA
    ? ["Term I", "Term II", "Term III", "Term IV"]
    : [selectedTerm];

  const termsToPrintBC = isAllTermsBC
    ? ["Unit Test 1", "Half Yearly", "Unit Test 2", "Annual"]
    : [selectedTerm];

  const computeRowBC = (
    stData: any,
    subjects: ReadonlyArray<{ key: string; label: string }>,
    term: string,
    format: "B" | "C"
  ) => {
    const termMax = getTermMax(term, maxMarksConfig);
    let totalObtained = 0;
    let totalPossibleMax = 0;
    let counted = 0;

    subjects.forEach((subj) => {
      const mObj = stData?.marks?.[`${subj.key}__${term}`];
      const cellMax = format === "C" ? getSubjectMaxForFormatC(subj.key, termMax) : termMax;
      const evalRes = evaluateMarkForAggregate(mObj?.total ?? mObj?.written, mObj?.grade, cellMax);
      if (evalRes.counted) {
        totalObtained += evalRes.obtained;
        totalPossibleMax += evalRes.max;
        counted++;
      }
    });

    const pctNum = totalPossibleMax > 0 ? (totalObtained / totalPossibleMax) * 100 : null;
    const percentage = pctNum !== null ? pctNum.toFixed(1) : "—";
    const grade = pctNum !== null ? calculateGradeFromPercentage(pctNum) : "—";
    return { totalObtained, totalPossibleMax, percentage, grade, counted };
  };

  const computeRowA = (stData: any, term: string) => {
    const termMax = maxMarksConfig.annualMax || 100;
    let totalObtained = 0;
    let totalPossibleMax = 0;
    let counted = 0;

    FORMAT_A_SUBJECTS.forEach((sub) => {
      const mObj = stData?.marks?.[`${sub.key}__${term}`];
      const evalRes = evaluateMarkForAggregate(mObj?.total ?? mObj?.written, mObj?.grade, termMax);
      if (evalRes.counted) {
        totalObtained += evalRes.obtained;
        totalPossibleMax += evalRes.max;
        counted++;
      }
    });

    const pctNum = totalPossibleMax > 0 ? (totalObtained / totalPossibleMax) * 100 : null;
    const percentage = pctNum !== null ? pctNum.toFixed(1) : "—";
    const grade = pctNum !== null ? convertScoreOrGradeToLetterGrade(pctNum) : "—";
    return { totalObtained, totalPossibleMax, percentage, grade, counted };
  };

  return (
    <div className="w-[297mm] min-h-[210mm] bg-white text-stone-950 font-sans p-4 mx-auto leading-tight print:w-full print:max-w-none print:p-1 print:m-0 print:shadow-none print:overflow-visible text-[9px]">
      {/* 1. Official Header */}
      <div className="border-b-2 border-stone-900 pb-2 mb-2.5 flex items-center justify-between gap-4">
        <div className="w-12 h-12 shrink-0 border border-stone-300 rounded p-0.5">
          <img
            src="/thphslogo.jpeg"
            alt="Town Hall Public High School"
            className="w-full h-full object-contain"
          />
        </div>

        <div className="text-center flex-1">
          <h1 className="text-base font-black uppercase tracking-wider text-stone-950 font-serif leading-none">
            TOWN HALL PUBLIC HIGH SCHOOL
          </h1>
          <p className="text-[9.5px] italic font-serif text-stone-700 mt-0.5">
            “A Tradition in Quality Education” • Kundari Rakabganj, Ramapuram, Lucknow - 226004
          </p>
          <div className="inline-block mt-1 bg-stone-900 text-white px-3.5 py-0.5 rounded-xs">
            <h2 className="text-[10px] font-bold uppercase tracking-widest font-sans">
              ACCUMULATIVE MARKS REGISTER — FORMAT {activeFormat}
            </h2>
          </div>
        </div>

        <div className="text-right text-[9.5px] font-mono shrink-0 space-y-0.5 border-l border-stone-300 pl-3">
          <div><strong>Class:</strong> {selectedClass}</div>
          <div><strong>Session:</strong> {selectedSessionYear}</div>
          <div><strong>Exam / Term:</strong> {selectedTerm}</div>
          <div><strong>Scholars:</strong> {students.length}</div>
        </div>
      </div>

      {/* 2. Format B Table (Classes 3–5) */}
      {activeFormat === "B" && (
        <div className="overflow-visible">
          <table className="w-full border-collapse border border-stone-900 text-[8px] table-auto">
            <thead>
              <tr className="bg-stone-100 text-stone-900 font-bold border-b border-stone-900">
                <th className="border border-stone-800 px-1 py-1 text-center">S.R.</th>
                <th className="border border-stone-800 px-1 py-1 text-center">Roll</th>
                <th className="border border-stone-800 px-1.5 py-1 text-left">Scholar Name</th>
                {isAllTermsBC && (
                  <th className="border border-stone-800 px-1 py-1 text-center">Term</th>
                )}
                {FORMAT_B_SUBJECTS.map((sub, idx) => (
                  <th key={sub.key} className="border border-stone-800 px-0.5 py-1 text-center font-semibold">
                    ({idx + 1}) {sub.shortLabel}
                  </th>
                ))}
                <th className="border border-stone-800 px-1 py-1 text-center font-bold bg-stone-200">Total</th>
                <th className="border border-stone-800 px-1 py-1 text-center font-bold bg-stone-200">%</th>
                <th className="border border-stone-800 px-1 py-1 text-center font-bold bg-stone-200">Grd</th>
                <th className="border border-stone-800 px-1 py-1 text-center">Rank</th>
                <th className="border border-stone-800 px-1 py-1 text-center">Attend.</th>
                <th className="border border-stone-800 px-1 py-1 text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {students.length === 0 ? (
                <tr>
                  <td colSpan={FORMAT_B_SUBJECTS.length + (isAllTermsBC ? 10 : 9)} className="p-4 text-center text-stone-500 italic">
                    No enrolled scholars found for this class and session.
                  </td>
                </tr>
              ) : (
                students.map((st) => {
                  const stData = gridData[st.srNumber] || {};
                  return (
                    <React.Fragment key={st.srNumber}>
                      {termsToPrintBC.map((term, tIdx) => {
                        const { totalObtained, totalPossibleMax, percentage, grade, counted } =
                          computeRowBC(stData, FORMAT_B_SUBJECTS, term, "B");

                        return (
                          <tr
                            key={`${st.srNumber}_${term}`}
                            className={`${tIdx === termsToPrintBC.length - 1 ? "border-b-2 border-stone-800" : "border-b border-stone-400"}`}
                          >
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 font-mono font-bold text-center align-middle">
                                  {st.srNumber}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 font-mono text-center align-middle">
                                  {stData.rollNumber || "—"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1.5 py-0.5 font-bold align-middle">
                                  {stData.fullName || st.fullName}
                                </td>
                              </>
                            )}
                            {isAllTermsBC && (
                              <td className="border border-stone-800 px-1 py-0.5 text-center font-mono font-semibold bg-stone-50">
                                {term}
                              </td>
                            )}
                            {FORMAT_B_SUBJECTS.map((sub) => {
                              const mObj = stData?.marks?.[`${sub.key}__${term}`];
                              const display =
                                mObj?.total !== "" && mObj?.total !== undefined && mObj?.total !== null
                                  ? mObj.total
                                  : mObj?.grade || "—";
                              return (
                                <td key={sub.key} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono">
                                  {display}
                                </td>
                              );
                            })}
                            <td className="border border-stone-800 px-1 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {counted > 0 ? `${totalObtained}/${totalPossibleMax}` : "—"}
                            </td>
                            <td className="border border-stone-800 px-1 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {percentage !== "—" ? `${percentage}%` : "—"}
                            </td>
                            <td className="border border-stone-800 px-1 py-0.5 text-center font-bold bg-stone-50">
                              {grade}
                            </td>
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 text-center font-mono font-bold align-middle">
                                  {stData.rank ? `#${stData.rank}` : "—"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 text-center font-mono align-middle">
                                  {stData.attendancePresent || "—"} / {stData.attendanceTotal || "200"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 text-center font-bold align-middle uppercase">
                                  {stData.resultStatus || "ENROLLED"}
                                </td>
                              </>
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
        </div>
      )}

      {/* 3. Format C Table (Classes 6–12) */}
      {activeFormat === "C" && (
        <div className="overflow-visible">
          <table className="w-full border-collapse border border-stone-900 text-[7.5px] table-auto">
            <thead>
              <tr className="bg-stone-100 text-stone-900 font-bold border-b border-stone-900">
                <th className="border border-stone-800 px-1 py-1 text-center">S.R.</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Roll</th>
                <th className="border border-stone-800 px-1 py-1 text-left">Scholar Name</th>
                {isAllTermsBC && (
                  <th className="border border-stone-800 px-0.5 py-1 text-center">Term</th>
                )}
                {FORMAT_C_SUBJECTS.map((sub, idx) => (
                  <th key={sub.key} className="border border-stone-800 px-0.5 py-1 text-center font-semibold">
                    ({idx + 1}) {sub.shortLabel}
                  </th>
                ))}
                <th className="border border-stone-800 px-0.5 py-1 text-center font-bold bg-stone-200">Total</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center font-bold bg-stone-200">%</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center font-bold bg-stone-200">Grd</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Rank</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Attend.</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {students.length === 0 ? (
                <tr>
                  <td colSpan={FORMAT_C_SUBJECTS.length + (isAllTermsBC ? 10 : 9)} className="p-4 text-center text-stone-500 italic">
                    No enrolled scholars found for this class and session.
                  </td>
                </tr>
              ) : (
                students.map((st) => {
                  const stData = gridData[st.srNumber] || {};
                  return (
                    <React.Fragment key={st.srNumber}>
                      {termsToPrintBC.map((term, tIdx) => {
                        const { totalObtained, totalPossibleMax, percentage, grade, counted } =
                          computeRowBC(stData, FORMAT_C_SUBJECTS, term, "C");

                        return (
                          <tr
                            key={`${st.srNumber}_${term}`}
                            className={`${tIdx === termsToPrintBC.length - 1 ? "border-b-2 border-stone-800" : "border-b border-stone-400"}`}
                          >
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 font-mono font-bold text-center align-middle">
                                  {st.srNumber}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-0.5 py-0.5 font-mono text-center align-middle">
                                  {stData.rollNumber || "—"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-1 py-0.5 font-bold align-middle">
                                  {stData.fullName || st.fullName}
                                </td>
                              </>
                            )}
                            {isAllTermsBC && (
                              <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-semibold bg-stone-50">
                                {term}
                              </td>
                            )}
                            {FORMAT_C_SUBJECTS.map((sub) => {
                              const mObj = stData?.marks?.[`${sub.key}__${term}`];
                              const display =
                                mObj?.total !== "" && mObj?.total !== undefined && mObj?.total !== null
                                  ? mObj.total
                                  : mObj?.grade || "—";
                              return (
                                <td key={sub.key} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono">
                                  {display}
                                </td>
                              );
                            })}
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {counted > 0 ? `${totalObtained}/${totalPossibleMax}` : "—"}
                            </td>
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {percentage !== "—" ? `${percentage}%` : "—"}
                            </td>
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-bold bg-stone-50">
                              {grade}
                            </td>
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-bold align-middle">
                                  {stData.rank ? `#${stData.rank}` : "—"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono align-middle">
                                  {stData.attendancePresent || "—"} / {stData.attendanceTotal || "200"}
                                </td>
                                <td rowSpan={termsToPrintBC.length} className="border border-stone-800 px-0.5 py-0.5 text-center font-bold align-middle uppercase">
                                  {stData.resultStatus || "ENROLLED"}
                                </td>
                              </>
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
        </div>
      )}

      {/* 4. Format A Table (Nursery – Class 2) */}
      {activeFormat === "A" && (
        <div className="overflow-visible">
          <table className="w-full border-collapse border border-stone-900 text-[7px] table-auto">
            <thead>
              <tr className="bg-stone-100 text-stone-900 font-bold border-b border-stone-900">
                <th className="border border-stone-800 px-1 py-1 text-center">S.R.</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Roll</th>
                <th className="border border-stone-800 px-1 py-1 text-left">Scholar Name</th>
                {isAllTermsA && (
                  <th className="border border-stone-800 px-0.5 py-1 text-center">Term</th>
                )}
                {FORMAT_A_SUBJECTS.map((sub, idx) => (
                  <th key={sub.key} className="border border-stone-800 px-0.5 py-1 text-center font-semibold">
                    ({idx + 1}) {sub.shortLabel}
                  </th>
                ))}
                <th className="border border-stone-800 px-0.5 py-1 text-center bg-stone-200">Total</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center bg-stone-200">%</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center bg-stone-200">Grd</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Attend.</th>
                <th className="border border-stone-800 px-0.5 py-1 text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {students.length === 0 ? (
                <tr>
                  <td colSpan={FORMAT_A_SUBJECTS.length + (isAllTermsA ? 9 : 8)} className="p-4 text-center text-stone-500 italic">
                    No enrolled scholars found for this class and session.
                  </td>
                </tr>
              ) : (
                students.map((st) => {
                  const stData = gridData[st.srNumber] || {};
                  return (
                    <React.Fragment key={st.srNumber}>
                      {termsToPrintA.map((term, tIdx) => {
                        const { totalObtained, totalPossibleMax, percentage, grade, counted } =
                          computeRowA(stData, term);
                        return (
                          <tr
                            key={`${st.srNumber}_${term}`}
                            className={`${tIdx === termsToPrintA.length - 1 ? "border-b-2 border-stone-800" : "border-b border-stone-400"}`}
                          >
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintA.length} className="border border-stone-800 px-1 py-0.5 font-mono font-bold text-center align-middle">
                                  {st.srNumber}
                                </td>
                                <td rowSpan={termsToPrintA.length} className="border border-stone-800 px-0.5 py-0.5 font-mono text-center align-middle">
                                  {stData.rollNumber || "—"}
                                </td>
                                <td rowSpan={termsToPrintA.length} className="border border-stone-800 px-1 py-0.5 font-bold align-middle">
                                  {stData.fullName || st.fullName}
                                </td>
                              </>
                            )}
                            {isAllTermsA && (
                              <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-semibold bg-stone-50">
                                {term}
                              </td>
                            )}
                            {FORMAT_A_SUBJECTS.map((sub) => {
                              const mObj = stData?.marks?.[`${sub.key}__${term}`];
                              const markVal =
                                mObj?.total !== "" && mObj?.total !== undefined && mObj?.total !== null
                                  ? mObj.total
                                  : mObj?.grade || "—";
                              return (
                                <td key={sub.key} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono">
                                  {markVal}
                                </td>
                              );
                            })}
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {counted > 0 ? `${totalObtained}/${totalPossibleMax}` : "—"}
                            </td>
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-mono font-bold bg-stone-50">
                              {percentage !== "—" ? `${percentage}%` : "—"}
                            </td>
                            <td className="border border-stone-800 px-0.5 py-0.5 text-center font-bold bg-stone-50 text-emerald-800">
                              {grade}
                            </td>
                            {tIdx === 0 && (
                              <>
                                <td rowSpan={termsToPrintA.length} className="border border-stone-800 px-0.5 py-0.5 text-center font-mono align-middle">
                                  {stData.attendancePresent || "—"} / {stData.attendanceTotal || "200"}
                                </td>
                                <td rowSpan={termsToPrintA.length} className="border border-stone-800 px-0.5 py-0.5 text-center font-bold align-middle uppercase">
                                  {stData.resultStatus || "ENROLLED"}
                                </td>
                              </>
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
        </div>
      )}

      {/* 5. Institutional Signatures Block */}
      <div className="mt-6 pt-5 border-t-2 border-stone-800 grid grid-cols-3 gap-8 text-center text-[9.5px] font-sans">
        <div>
          <div className="border-t border-stone-800 pt-1 font-bold uppercase tracking-wider">
            Class Teacher Signature
          </div>
          <span className="text-[8.5px] text-stone-500">Verified Marks Entries</span>
        </div>
        <div>
          <div className="border-t border-stone-800 pt-1 font-bold uppercase tracking-wider">
            Examination Controller / In-Charge
          </div>
          <span className="text-[8.5px] text-stone-500">Tabulated &amp; Cross-Checked</span>
        </div>
        <div>
          <div className="border-t border-stone-800 pt-1 font-bold uppercase tracking-wider">
            Principal / Director Signature
          </div>
          <span className="text-[8.5px] text-stone-500">Official Institutional Seal</span>
        </div>
      </div>
    </div>
  );
}
