"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { recordAuditLogAction } from "./audit";
import {
  normalizeSessionYear,
  areSessionsEqual,
  resolveClassIndex,
  resolveCanonicalClassName,
  evaluateMarkForAggregate,
  stripPromotedPrefix,
} from "@/lib/classHierarchy";
import { getActiveSessionYear } from "@/lib/schoolSettings";

export interface MarkItemPayload {
  subjectName: string;
  examType: string;
  oralMarksObtained?: number | null;
  oralMaxMarks?: number | null;
  writtenMarksObtained?: number | null;
  writtenMaxMarks?: number | null;
  totalMarksObtained?: number | null;
  totalMaxMarks?: number | null;
  grade?: string | null;
}

export interface SoftSkillItemPayload {
  skillName: string;
  term: string;
  grade: string;
  remarks?: string | null;
}

export interface StudentAccumulativeEntry {
  srNumber: string;
  rollNumber?: string;
  bloodGroup?: string;
  height?: string;
  weight?: string;
  distanceFromSchool?: number | null;
  fatherQualification?: string;
  motherQualification?: string;
  resultStatus?: string;
  attendancePresent?: number | null;
  attendanceTotal?: number | null;
  marks: MarkItemPayload[];
  softSkills?: SoftSkillItemPayload[];
}

export interface SaveAccumulativeMarksPayload {
  sessionYear: string;
  className: string;
  students: StudentAccumulativeEntry[];
}

/**
 * Recomputes deterministic class-level AcademicSession.rank (1, 2, 2, 4...) for all active
 * students in a given (sessionYear, className) using the strict AB/0 denominator integrity rule.
 */
async function recomputeClassRanks(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  canonicalYear: string,
  canonicalClass: string
) {
  const targetClassIdx = resolveClassIndex(canonicalClass);
  const allSessions = await tx.academicSession.findMany({
    where: {
      student: {
        recordStatus: { notIn: ["TC_ISSUED", "REJECTED"] },
      },
    },
    include: {
      marks: true,
    },
  });

  const cohort = allSessions.filter(
    (s) =>
      areSessionsEqual(s.sessionYear, canonicalYear) &&
      resolveClassIndex(s.className) === targetClassIdx
  );

  if (cohort.length === 0) return;

  const scored: Array<{ id: string; pct: number; hasMarks: boolean }> = cohort.map((sess) => {
    let obtained = 0;
    let max = 0;
    for (const m of sess.marks) {
      const mMax = m.totalMaxMarks && m.totalMaxMarks > 0 ? m.totalMaxMarks : m.writtenMaxMarks && m.writtenMaxMarks > 0 ? m.writtenMaxMarks : 100;
      const evalRes = evaluateMarkForAggregate(m.totalMarksObtained, m.grade, mMax);
      if (evalRes.counted) {
        obtained += evalRes.obtained;
        max += evalRes.max;
      }
    }
    const pct = max > 0 ? Math.round((obtained / max) * 10000) / 100 : -1;
    return { id: sess.id, pct, hasMarks: max > 0 };
  });

  const ranked = scored
    .filter((s) => s.hasMarks)
    .sort((a, b) => b.pct - a.pct);

  let currentRank = 0;
  let lastPct: number | null = null;
  const rankMap = new Map<string, number | null>();

  ranked.forEach((item, idx) => {
    if (lastPct === null || item.pct < lastPct) {
      currentRank = idx + 1;
      lastPct = item.pct;
    }
    rankMap.set(item.id, currentRank);
  });

  for (const item of scored) {
    const newRank = item.hasMarks ? (rankMap.get(item.id) ?? null) : null;
    await tx.academicSession.update({
      where: { id: item.id },
      data: { rank: newRank },
    });
  }
}

export async function saveAccumulativeMarksAction(payload: SaveAccumulativeMarksPayload) {
  try {
    const { sessionYear, className, students } = payload;

    if (!sessionYear || !className || !students || students.length === 0) {
      return { success: false, error: "Missing required session, class, or student entries." };
    }

    const canonicalClass = resolveCanonicalClassName(className);
    const canonicalYear = normalizeSessionYear(sessionYear);

    await prisma.$transaction(async (tx) => {
      for (const entry of students) {
        if (!entry.srNumber) continue;

        const student = await tx.student.findUnique({
          where: { srNumber: entry.srNumber },
          include: { parents: true },
        });

        if (!student) continue;

        if (student.recordStatus === "TC_ISSUED") {
          throw new Error(
            `Scholar "${entry.srNumber}" has an issued Transfer Certificate. Their academic record is permanently frozen and cannot be modified.`
          );
        }

        // Update Student demographics & physical metrics
        let medicalNotes = student.medicalConditions || "";
        if (entry.height || entry.weight) {
          const hwTag = `[Physique: Ht ${entry.height || "-"} cm, Wt ${entry.weight || "-"} kg]`;
          if (medicalNotes.includes("[Physique:")) {
            medicalNotes = medicalNotes.replace(/\[Physique:[^\]]+\]/, hwTag);
          } else {
            medicalNotes = medicalNotes ? `${medicalNotes} ${hwTag}` : hwTag;
          }
        }

        await tx.student.update({
          where: { srNumber: entry.srNumber },
          data: {
            bloodGroup: entry.bloodGroup !== undefined ? entry.bloodGroup || null : student.bloodGroup,
            distanceFromSchool:
              entry.distanceFromSchool !== undefined && entry.distanceFromSchool !== null
                ? entry.distanceFromSchool
                : student.distanceFromSchool,
            medicalConditions: medicalNotes || null,
          },
        });

        // Update or Upsert Father & Mother qualifications
        if (entry.fatherQualification !== undefined) {
          const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
          if (father) {
            await tx.parent.update({
              where: { id: father.id },
              data: { educationQualification: entry.fatherQualification || null },
            });
          } else if (entry.fatherQualification) {
            await tx.parent.create({
              data: {
                studentSrNumber: entry.srNumber,
                relationType: "Father",
                firstName: "Father",
                lastName: "",
                educationQualification: entry.fatherQualification,
              },
            });
          }
        }

        if (entry.motherQualification !== undefined) {
          const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
          if (mother) {
            await tx.parent.update({
              where: { id: mother.id },
              data: { educationQualification: entry.motherQualification || null },
            });
          } else if (entry.motherQualification) {
            await tx.parent.create({
              data: {
                studentSrNumber: entry.srNumber,
                relationType: "Mother",
                firstName: "Mother",
                lastName: "",
                educationQualification: entry.motherQualification,
              },
            });
          }
        }

        // Find or create AcademicSession strictly by canonical (studentSrNumber, sessionYear)
        const allStudentSessions = await tx.academicSession.findMany({
          where: { studentSrNumber: entry.srNumber },
        });

        let academicSession = allStudentSessions.find((s) =>
          areSessionsEqual(s.sessionYear, canonicalYear)
        );

        if (!academicSession) {
          academicSession = await tx.academicSession.create({
            data: {
              studentSrNumber: entry.srNumber,
              sessionYear: canonicalYear,
              className: canonicalClass,
              rollNumber: entry.rollNumber || null,
              totalMeetingsPresent: entry.attendancePresent !== undefined ? entry.attendancePresent : null,
              totalMeetings: entry.attendanceTotal !== undefined ? entry.attendanceTotal : null,
              annualAttendance: entry.attendancePresent !== undefined ? entry.attendancePresent : null,
              annualTotalDays: entry.attendanceTotal !== undefined ? entry.attendanceTotal : null,
              resultStatus: entry.resultStatus || "ENROLLED",
            },
          });
        } else {
          academicSession = await tx.academicSession.update({
            where: { id: academicSession.id },
            data: {
              rollNumber: entry.rollNumber !== undefined ? entry.rollNumber : academicSession.rollNumber,
              totalMeetingsPresent:
                entry.attendancePresent !== undefined ? entry.attendancePresent : academicSession.totalMeetingsPresent,
              totalMeetings:
                entry.attendanceTotal !== undefined ? entry.attendanceTotal : academicSession.totalMeetings,
              annualAttendance:
                entry.attendancePresent !== undefined ? entry.attendancePresent : academicSession.annualAttendance,
              annualTotalDays:
                entry.attendanceTotal !== undefined ? entry.attendanceTotal : academicSession.annualTotalDays,
              resultStatus: entry.resultStatus !== undefined ? entry.resultStatus : academicSession.resultStatus,
            },
          });
        }

        const sessionId = academicSession.id;

        // Upsert Marks with exact Max Marks, AB/ML codes, and Letter Grades
        if (entry.marks && entry.marks.length > 0) {
          for (const m of entry.marks) {
            if (!m.subjectName || !m.examType) continue;

            if (
              (m.oralMarksObtained !== null && m.oralMarksObtained !== undefined && m.oralMarksObtained < 0) ||
              (m.writtenMarksObtained !== null && m.writtenMarksObtained !== undefined && m.writtenMarksObtained < 0) ||
              (m.totalMarksObtained !== null && m.totalMarksObtained !== undefined && m.totalMarksObtained < 0)
            ) {
              throw new Error(`Negative marks are not allowed for ${m.subjectName} (${m.examType}).`);
            }

            if (
              (m.oralMarksObtained !== null && m.oralMarksObtained !== undefined && m.oralMaxMarks !== null && m.oralMaxMarks !== undefined && m.oralMarksObtained > m.oralMaxMarks) ||
              (m.writtenMarksObtained !== null && m.writtenMarksObtained !== undefined && m.writtenMaxMarks !== null && m.writtenMaxMarks !== undefined && m.writtenMarksObtained > m.writtenMaxMarks) ||
              (m.totalMarksObtained !== null && m.totalMarksObtained !== undefined && m.totalMaxMarks !== null && m.totalMaxMarks !== undefined && m.totalMarksObtained > m.totalMaxMarks)
            ) {
              throw new Error(`Marks obtained cannot exceed maximum marks for ${m.subjectName} (${m.examType}).`);
            }

            const existingMark = await tx.mark.findFirst({
              where: {
                academicSessionId: sessionId,
                subjectName: m.subjectName,
                examType: m.examType,
              },
            });

            if (existingMark) {
              await tx.mark.update({
                where: { id: existingMark.id },
                data: {
                  oralMarksObtained: m.oralMarksObtained !== undefined ? m.oralMarksObtained : existingMark.oralMarksObtained,
                  oralMaxMarks: m.oralMaxMarks !== undefined ? m.oralMaxMarks : existingMark.oralMaxMarks,
                  writtenMarksObtained: m.writtenMarksObtained !== undefined ? m.writtenMarksObtained : existingMark.writtenMarksObtained,
                  writtenMaxMarks: m.writtenMaxMarks !== undefined ? m.writtenMaxMarks : existingMark.writtenMaxMarks,
                  totalMarksObtained: m.totalMarksObtained !== undefined ? m.totalMarksObtained : existingMark.totalMarksObtained,
                  totalMaxMarks: m.totalMaxMarks !== undefined ? m.totalMaxMarks : existingMark.totalMaxMarks,
                  grade: m.grade !== undefined ? m.grade : existingMark.grade,
                },
              });
            } else if (
              m.totalMarksObtained !== null ||
              m.oralMarksObtained !== null ||
              m.writtenMarksObtained !== null ||
              (m.grade !== null && m.grade !== undefined && m.grade !== "")
            ) {
              await tx.mark.create({
                data: {
                  academicSessionId: sessionId,
                  subjectName: m.subjectName,
                  examType: m.examType,
                  oralMarksObtained: m.oralMarksObtained ?? null,
                  oralMaxMarks: m.oralMaxMarks ?? null,
                  writtenMarksObtained: m.writtenMarksObtained ?? null,
                  writtenMaxMarks: m.writtenMaxMarks ?? null,
                  totalMarksObtained: m.totalMarksObtained ?? null,
                  totalMaxMarks: m.totalMaxMarks ?? null,
                  grade: m.grade ?? null,
                },
              });
            }
          }
        }

        // Upsert SoftSkills
        if (entry.softSkills && entry.softSkills.length > 0) {
          for (const s of entry.softSkills) {
            if (!s.skillName || !s.term) continue;

            const existingSkill = await tx.softSkill.findFirst({
              where: {
                academicSessionId: sessionId,
                skillName: s.skillName,
                term: s.term,
              },
            });

            if (existingSkill) {
              await tx.softSkill.update({
                where: { id: existingSkill.id },
                data: {
                  grade: s.grade,
                  remarks: s.remarks !== undefined ? s.remarks : existingSkill.remarks,
                },
              });
            } else if (s.grade) {
              await tx.softSkill.create({
                data: {
                  academicSessionId: sessionId,
                  skillName: s.skillName,
                  term: s.term,
                  grade: s.grade,
                  remarks: s.remarks ?? null,
                },
              });
            }
          }
        }
      }

      // Compute & persist live class-level ranks for this cohort
      await recomputeClassRanks(tx, canonicalYear, canonicalClass);
    });

    // Record AuditLog OUTSIDE transaction
    const firstStudent = students[0]?.srNumber;
    if (firstStudent) {
      await recordAuditLogAction({
        actionType: "MARKS_SUBMITTED",
        studentSrNumber: firstStudent,
        prefix: "MRK",
        details: {
          className: canonicalClass,
          sessionYear: canonicalYear,
          studentsUpdatedCount: students.length,
          submittedAt: new Date().toISOString(),
          status: "SAVED_WITH_RANKS",
        },
      });
    }

    revalidatePath("/registers/data-entry");
    revalidatePath("/promotions");
    revalidatePath("/directory");
    revalidatePath("/director-dashboard");
    revalidatePath("/");

    students.forEach((entry) => {
      if (entry.srNumber) {
        const cleanSr = entry.srNumber.trim().toUpperCase();
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/mid-levels`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/lower-primary`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/pre-primary`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/class-ix`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-card`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-back-page`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-front-page`);
        revalidatePath(`/students/${encodeURIComponent(cleanSr)}/transfer-certificate`);
      }
    });

    return {
      success: true,
      message: `Saved marks & recalculated class ranks for ${students.length} scholar(s) in ${canonicalClass} (${canonicalYear}).`,
      count: students.length,
    };
  } catch (error: unknown) {
    console.error("Failed to save accumulative marks:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save accumulative marks register.",
    };
  }
}

/**
 * Direct In-Place Tweak & Edit action for Report Cards.
 * Wraps all writes in prisma.$transaction and persists teacherRemark, attendance,
 * rank, resultStatus, and promotedToClass directly to AcademicSession columns.
 */
export interface SaveReportCardOverridePayload {
  srNumber: string;
  className: string;
  sessionYear: string;
  subjectMarks?: Record<
    string,
    {
      ut1?: number | string;
      ut1Max?: number | string;
      halfYearly?: number | string;
      halfYearlyMax?: number | string;
      ut2?: number | string;
      ut2Max?: number | string;
      annual?: number | string;
      annualMax?: number | string;
      grade?: string;
    }
  >;
  grades?: Record<string, { halfYearly?: string; annual?: string; term1?: string; term2?: string; term3?: string; term4?: string }>;
  attendanceHalfYearly?: string | null;
  attendanceAnnual?: string | null;
  rankInClass?: string | null;
  teacherRemark?: string | null;
  resultStatus?: string | null;
  promotedToClass?: string | null;
  passedAndPromotedToClass?: string | null;
}

function parseRankInt(rankText: string | null | undefined): number | null {
  if (!rankText) return null;
  const trimmed = rankText.trim();
  if (!trimmed || trimmed === "—") return null;
  const match = trimmed.match(/\d+/);
  if (!match) return null;
  const n = parseInt(match[0], 10);
  return isNaN(n) || n <= 0 ? null : n;
}

export async function saveReportCardOverrideAction(payload: SaveReportCardOverridePayload) {
  try {
    const {
      srNumber,
      className,
      sessionYear,
      subjectMarks,
      grades,
      attendanceHalfYearly,
      attendanceAnnual,
      rankInClass,
      teacherRemark,
      resultStatus,
      promotedToClass,
      passedAndPromotedToClass,
    } = payload;

    if (!srNumber) {
      return { success: false, error: "Scholar Register Number is required." };
    }

    const cleanSr = srNumber.trim().toUpperCase();
    const activeDefaultSession = await getActiveSessionYear();
    const canonicalClass = resolveCanonicalClassName(className);
    const canonicalYear = normalizeSessionYear(sessionYear, activeDefaultSession);

    const student = await prisma.student.findUnique({
      where: { srNumber: cleanSr },
      include: { academicSessions: true },
    });

    if (!student) {
      return { success: false, error: `Student with S.R. Number "${cleanSr}" not found.` };
    }

    if (student.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error: "This student's Transfer Certificate has been issued. Their academic record is permanently frozen in the TC Register and cannot be modified.",
      };
    }

    // Resolve canonical resultStatus & promotedToClass without double "Promoted to Promoted to" prefix
    const rawPromotedInput = promotedToClass !== undefined ? promotedToClass : passedAndPromotedToClass;
    const cleanedPromotedTarget = stripPromotedPrefix(rawPromotedInput);

    let resolvedResultStatus: string | undefined = resultStatus ? resultStatus.trim().toUpperCase() : undefined;
    let resolvedPromotedToClass: string | null | undefined =
      rawPromotedInput !== undefined ? (cleanedPromotedTarget || null) : undefined;

    if (!resolvedResultStatus && rawPromotedInput !== undefined) {
      const upper = (rawPromotedInput || "").trim().toUpperCase();
      if (!upper || upper === "—" || upper === "ENROLLED") {
        resolvedResultStatus = "ENROLLED";
        resolvedPromotedToClass = null;
      } else if (upper.includes("DETAIN") || upper.includes("REPEAT") || upper.includes("FAIL")) {
        resolvedResultStatus = "DETAINED";
      } else if (upper.includes("PASSED OUT") || upper === "PASSED_OUT" || upper.includes("GRADUAT")) {
        resolvedResultStatus = "PASSED_OUT";
        resolvedPromotedToClass = "Passed Out";
      } else {
        resolvedResultStatus = "PROMOTED";
        resolvedPromotedToClass = cleanedPromotedTarget || null;
      }
    }

    const parsedRank = rankInClass !== undefined ? parseRankInt(rankInClass) : undefined;

    await prisma.$transaction(async (tx) => {
      const existingSessions = await tx.academicSession.findMany({
        where: { studentSrNumber: cleanSr },
      });

      let session = existingSessions.find((s) => areSessionsEqual(s.sessionYear, canonicalYear));

      const sessionData: {
        teacherRemark?: string | null;
        attendanceHalfYearly?: string | null;
        attendanceAnnual?: string | null;
        rank?: number | null;
        resultStatus?: string | null;
        promotedToClass?: string | null;
      } = {};

      if (teacherRemark !== undefined) {
        sessionData.teacherRemark = teacherRemark?.trim() || null;
      }
      if (attendanceHalfYearly !== undefined) {
        const cleanHy = attendanceHalfYearly?.trim();
        sessionData.attendanceHalfYearly = cleanHy && cleanHy !== "—" ? cleanHy : null;
      }
      if (attendanceAnnual !== undefined) {
        const cleanAnn = attendanceAnnual?.trim();
        sessionData.attendanceAnnual = cleanAnn && cleanAnn !== "—" ? cleanAnn : null;
      }
      if (parsedRank !== undefined) {
        sessionData.rank = parsedRank;
      }
      if (resolvedResultStatus !== undefined) {
        sessionData.resultStatus = resolvedResultStatus;
      }
      if (resolvedPromotedToClass !== undefined) {
        sessionData.promotedToClass = resolvedPromotedToClass;
      }

      if (!session) {
        session = await tx.academicSession.create({
          data: {
            studentSrNumber: cleanSr,
            sessionYear: canonicalYear,
            className: canonicalClass,
            resultStatus: resolvedResultStatus || "ENROLLED",
            promotedToClass: resolvedPromotedToClass ?? null,
            teacherRemark: sessionData.teacherRemark ?? null,
            attendanceHalfYearly: sessionData.attendanceHalfYearly ?? null,
            attendanceAnnual: sessionData.attendanceAnnual ?? null,
            rank: parsedRank ?? null,
          },
        });
      } else {
        session = await tx.academicSession.update({
          where: { id: session.id },
          data: sessionData,
        });
      }

      const sessionId = session.id;

      // Upsert or cleanly nullify Subject Marks
      if (subjectMarks) {
        for (const [subjectName, markRec] of Object.entries(subjectMarks)) {
          const examEntries = [
            { type: "Unit Test 1", val: markRec.ut1, max: markRec.ut1Max ?? 30 },
            { type: "Half Yearly", val: markRec.halfYearly, max: markRec.halfYearlyMax ?? 70 },
            { type: "Unit Test 2", val: markRec.ut2, max: markRec.ut2Max ?? 30 },
            { type: "Annual", val: markRec.annual, max: markRec.annualMax ?? 70 },
          ];

          for (const exam of examEntries) {
            if (exam.val === undefined) continue;

            const existingMark = await tx.mark.findFirst({
              where: {
                academicSessionId: sessionId,
                subjectName,
                examType: exam.type,
              },
            });

            // Clearing a mark to "" or null cleanly nullifies both score AND stale grade
            if (exam.val === "" || exam.val === null) {
              if (existingMark) {
                await tx.mark.update({
                  where: { id: existingMark.id },
                  data: {
                    totalMarksObtained: null,
                    writtenMarksObtained: null,
                    oralMarksObtained: null,
                    grade: null,
                  },
                });
              }
              continue;
            }

            const strVal = String(exam.val).trim().toUpperCase();
            const parsedMax = typeof exam.max === "number" ? exam.max : parseFloat(String(exam.max)) || 100;

            if (strVal === "AB" || strVal === "ABSENT" || strVal === "ML" || strVal === "LEAVE") {
              const code = strVal.startsWith("AB") ? "AB" : "ML";
              if (existingMark) {
                await tx.mark.update({
                  where: { id: existingMark.id },
                  data: {
                    totalMarksObtained: null,
                    writtenMarksObtained: null,
                    totalMaxMarks: parsedMax,
                    writtenMaxMarks: parsedMax,
                    grade: code,
                  },
                });
              } else {
                await tx.mark.create({
                  data: {
                    academicSessionId: sessionId,
                    subjectName,
                    examType: exam.type,
                    totalMarksObtained: null,
                    writtenMarksObtained: null,
                    totalMaxMarks: parsedMax,
                    writtenMaxMarks: parsedMax,
                    grade: code,
                  },
                });
              }
              continue;
            }

            const numVal = typeof exam.val === "number" ? exam.val : parseFloat(strVal);
            if (isNaN(numVal)) continue;

            if (numVal < 0) {
              throw new Error(`Negative marks are not allowed for ${subjectName} (${exam.type}).`);
            }
            if (parsedMax > 0 && numVal > parsedMax) {
              throw new Error(`Marks (${numVal}) cannot exceed max marks (${parsedMax}) for ${subjectName} (${exam.type}).`);
            }

            if (existingMark) {
              await tx.mark.update({
                where: { id: existingMark.id },
                data: {
                  totalMarksObtained: numVal,
                  totalMaxMarks: parsedMax,
                  writtenMarksObtained: numVal,
                  writtenMaxMarks: parsedMax,
                  grade: markRec.grade || null,
                },
              });
            } else {
              await tx.mark.create({
                data: {
                  academicSessionId: sessionId,
                  subjectName,
                  examType: exam.type,
                  totalMarksObtained: numVal,
                  totalMaxMarks: parsedMax,
                  writtenMarksObtained: numVal,
                  writtenMaxMarks: parsedMax,
                  grade: markRec.grade || null,
                },
              });
            }
          }
        }
      }

      // Upsert or clear Co-Scholastic & Soft Skills
      if (grades) {
        for (const [skillName, termGrades] of Object.entries(grades)) {
          const terms = [
            { term: "Half Yearly", grade: termGrades.halfYearly },
            { term: "Annual", grade: termGrades.annual },
            { term: "Term 1", grade: termGrades.term1 },
            { term: "Term 2", grade: termGrades.term2 },
            { term: "Term 3", grade: termGrades.term3 },
            { term: "Term 4", grade: termGrades.term4 },
          ];

          for (const t of terms) {
            if (t.grade === undefined) continue;

            const existingSkill = await tx.softSkill.findFirst({
              where: {
                academicSessionId: sessionId,
                skillName,
                term: t.term,
              },
            });

            const cleanGrade = String(t.grade).trim();
            if (!cleanGrade) {
              if (existingSkill) {
                await tx.softSkill.delete({ where: { id: existingSkill.id } });
              }
              continue;
            }

            if (existingSkill) {
              await tx.softSkill.update({
                where: { id: existingSkill.id },
                data: { grade: cleanGrade },
              });
            } else {
              await tx.softSkill.create({
                data: {
                  academicSessionId: sessionId,
                  skillName,
                  term: t.term,
                  grade: cleanGrade,
                },
              });
            }
          }
        }
      }
    });

    // Record AuditLog OUTSIDE transaction
    await recordAuditLogAction({
      actionType: "REPORT_CARD_MODIFIED",
      studentSrNumber: cleanSr,
      prefix: "RC-MOD",
      details: {
        className: canonicalClass,
        sessionYear: canonicalYear,
        teacherRemark: teacherRemark || "—",
        rankInClass: rankInClass || "—",
        attendanceHalfYearly: attendanceHalfYearly || "—",
        attendanceAnnual: attendanceAnnual || "—",
        resultStatus: resolvedResultStatus || "UNCHANGED",
        promotedToClass: resolvedPromotedToClass || "—",
        timestamp: new Date().toISOString(),
      },
    });

    revalidatePath(`/students/${encodeURIComponent(cleanSr)}`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/mid-levels`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/lower-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/pre-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/class-ix`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-card`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-back-page`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-front-page`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/transfer-certificate`);
    revalidatePath("/director-dashboard");
    revalidatePath("/registers/data-entry");
    revalidatePath("/promotions");
    revalidatePath("/directory");
    revalidatePath("/");

    return {
      success: true,
      message: `Report card changes for Scholar "${cleanSr}" saved to database.`,
    };
  } catch (error: unknown) {
    console.error("Report card override error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save report card changes.",
    };
  }
}

/**
 * Enterprise Audit Logger for inline actions
 */
export async function logEditAction(
  studentSrNumber: string,
  actionType: string = "REPORT_CARD_INLINE_EDIT",
  details: Record<string, unknown> | string = {}
) {
  return await recordAuditLogAction({
    actionType: actionType as any,
    studentSrNumber: studentSrNumber.trim().toUpperCase(),
    prefix: "EDT",
    details,
  });
}

export interface UpdateStudentSubjectMarkPayload {
  studentSrNumber: string;
  subjectId: string;
  examType: string;
  marksObtained?: number | string | null;
  maxMarks?: number | string | null;
  academicSessionId?: string;
  className?: string;
  sessionYear?: string;
}

/**
 * Atomic Server Action for inline score editing & real-time onBlur auto-save.
 */
export async function updateStudentSubjectMark(payload: UpdateStudentSubjectMarkPayload) {
  try {
    const {
      studentSrNumber,
      subjectId,
      examType,
      marksObtained,
      maxMarks,
      academicSessionId,
      className,
      sessionYear,
    } = payload;

    if (!studentSrNumber || !subjectId || !examType) {
      return { success: false, error: "Student S.R. Number, Subject ID, and Exam Type are required." };
    }

    const cleanSr = studentSrNumber.trim().toUpperCase();
    const cleanSubject = subjectId.trim();
    const activeDefaultSession = await getActiveSessionYear();

    // Standardize Exam Type (handles TERM 2 -> Half Yearly and UT2 / TEST 2 -> Unit Test 2 accurately!)
    let normalizedExam = examType.trim();
    const examUpper = normalizedExam.toUpperCase();
    if (examUpper.includes("UT2") || examUpper.includes("UT 2") || examUpper.includes("TEST 2") || examUpper.includes("ASSESSMENT 2") || examUpper.includes("TERM 3") || examUpper.includes("TERM III")) {
      normalizedExam = "Unit Test 2";
    } else if (examUpper.includes("UT1") || examUpper.includes("UT 1") || examUpper.includes("TEST 1") || examUpper.includes("ASSESSMENT 1") || examUpper.includes("TERM 1") || examUpper.includes("TERM I")) {
      normalizedExam = "Unit Test 1";
    } else if (examUpper.includes("HALF") || examUpper.includes("HY") || examUpper.includes("MID") || examUpper.includes("TERM 2") || examUpper.includes("TERM II")) {
      normalizedExam = "Half Yearly";
    } else if (examUpper.includes("ANNUAL") || examUpper.includes("FINAL") || examUpper.includes("YEARLY") || examUpper.includes("TERM 4") || examUpper.includes("TERM IV")) {
      normalizedExam = "Annual";
    }

    // Parse numeric mark, AB/ML, or letter/star/dual grade (e.g. "A / B", "A+ / —", "**** / ***"), or blank clear
    let numScore: number | null = null;
    let specialCode: string | null = null;
    const isBlankClear = marksObtained === undefined || marksObtained === null || String(marksObtained).trim() === "";

    if (!isBlankClear) {
      const rawStr = String(marksObtained).trim();
      const str = rawStr.toUpperCase();
      if (str === "AB" || str === "ABSENT") {
        specialCode = "AB";
      } else if (str === "ML" || str === "LEAVE") {
        specialCode = "ML";
      } else if (rawStr.includes("/")) {
        // Preserve slash-separated dual grades (e.g. "A / B", "A+ / —", "**** / ***") verbatim
        specialCode = rawStr;
      } else {
        const parsed = typeof marksObtained === "number" ? marksObtained : Number(str);
        if (!isNaN(parsed) && str !== "") {
          numScore = parsed;
        } else {
          // Preserve single letter/star grade strings verbatim
          specialCode = rawStr;
        }
      }
    }

    let numMax: number = 100;
    if (maxMarks !== undefined && maxMarks !== null && maxMarks !== "") {
      const parsedMax = typeof maxMarks === "number" ? maxMarks : parseFloat(String(maxMarks).trim());
      if (!isNaN(parsedMax) && parsedMax > 0) {
        numMax = parsedMax;
      }
    } else {
      if (normalizedExam === "Unit Test 1" || normalizedExam === "Unit Test 2") numMax = 30;
      else if (normalizedExam === "Half Yearly" || normalizedExam === "Annual") numMax = 70;
    }

    let grade: string | null = specialCode;
    if (numScore !== null && numMax > 0) {
      const pct = (numScore / numMax) * 100;
      if (pct >= 91) grade = "A1";
      else if (pct >= 81) grade = "A2";
      else if (pct >= 71) grade = "B1";
      else if (pct >= 61) grade = "B2";
      else if (pct >= 51) grade = "C1";
      else if (pct >= 41) grade = "C2";
      else if (pct >= 33) grade = "D";
      else if (pct >= 21) grade = "E1";
      else grade = "E2";
    }

    const student = await prisma.student.findUnique({
      where: { srNumber: cleanSr },
      include: {
        academicSessions: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!student) {
      return { success: false, error: `Student with S.R. No "${cleanSr}" not found.` };
    }

    if (student.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error: "This student's Transfer Certificate has been issued. Their academic record is permanently frozen in the TC Register and cannot be modified.",
      };
    }

    if (numScore !== null) {
      if (numScore < 0) {
        return { success: false, error: "Negative marks are not allowed." };
      }
      if (numMax > 0 && numScore > numMax) {
        return { success: false, error: `Marks obtained (${numScore}) cannot exceed maximum marks (${numMax}).` };
      }
    }

    const canonicalYear = normalizeSessionYear(sessionYear, activeDefaultSession);
    const canonicalClass = resolveCanonicalClassName(className || student.currentClass || "Class 5");

    let targetSession = academicSessionId
      ? student.academicSessions.find((s) => s.id === academicSessionId)
      : sessionYear
      ? student.academicSessions.find((s) => areSessionsEqual(s.sessionYear, canonicalYear))
      : student.academicSessions[0];

    if (!targetSession) {
      targetSession = await prisma.academicSession.create({
        data: {
          studentSrNumber: cleanSr,
          sessionYear: canonicalYear,
          className: canonicalClass,
          resultStatus: "ENROLLED",
        },
      });
    }

    const sessionId = targetSession.id;

    const existingMark = await prisma.mark.findFirst({
      where: {
        academicSessionId: sessionId,
        subjectName: cleanSubject,
        examType: normalizedExam,
      },
    });

    let savedMark;
    if (existingMark) {
      savedMark = await prisma.mark.update({
        where: { id: existingMark.id },
        data: {
          totalMarksObtained: numScore,
          writtenMarksObtained: numScore,
          totalMaxMarks: numMax,
          writtenMaxMarks: numMax,
          // When cleared to blank, explicitly wipe stale grade to null!
          grade: isBlankClear ? null : grade,
        },
      });
    } else {
      savedMark = await prisma.mark.create({
        data: {
          academicSessionId: sessionId,
          subjectName: cleanSubject,
          examType: normalizedExam,
          totalMarksObtained: numScore,
          writtenMarksObtained: numScore,
          totalMaxMarks: numMax,
          writtenMaxMarks: numMax,
          grade: isBlankClear ? null : grade,
        },
      });
    }

    await logEditAction(cleanSr, "REPORT_CARD_INLINE_EDIT", {
      subjectId: cleanSubject,
      examType: normalizedExam,
      newScore: numScore,
      maxMarks: numMax,
      grade: isBlankClear ? null : grade,
      sessionId,
      timestamp: new Date().toISOString(),
    });

    revalidatePath(`/students/${encodeURIComponent(cleanSr)}`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/mid-levels`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/lower-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/pre-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/class-ix`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-card`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-back-page`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/sr-front-page`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/transfer-certificate`);
    revalidatePath("/registers/data-entry");
    revalidatePath("/promotions");
    revalidatePath("/directory");

    return {
      success: true,
      data: {
        id: savedMark.id,
        subjectName: savedMark.subjectName,
        examType: savedMark.examType,
        totalMarksObtained: savedMark.totalMarksObtained,
        totalMaxMarks: savedMark.totalMaxMarks,
        grade: savedMark.grade,
      },
    };
  } catch (error: unknown) {
    console.error("Failed to update student mark inline:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update mark.",
    };
  }
}

export interface UpdateSoftSkillPayload {
  studentSrNumber: string;
  skillName: string;
  term: string;
  grade: string;
  academicSessionId?: string;
  className?: string;
  sessionYear?: string;
  remarks?: string;
}

/**
 * Server Action for inline editing & real-time auto-saving of Project Grades & Co-Scholastic skills.
 * Scopes strictly to the matching (sessionYear, className) AcademicSession and allows clearing to "".
 */
export async function updateStudentSoftSkillMark(payload: UpdateSoftSkillPayload) {
  try {
    const {
      studentSrNumber,
      skillName,
      term,
      grade,
      academicSessionId,
      className,
      sessionYear,
      remarks,
    } = payload;

    if (!studentSrNumber || !skillName || !term) {
      return { success: false, error: "Student S.R. Number, Skill/Project Name, and Term are required." };
    }

    const cleanSr = studentSrNumber.trim().toUpperCase();
    const cleanSkill = skillName.trim();
    const cleanTerm = term.trim();
    const cleanGrade = (grade || "").trim();
    const activeDefaultSession = await getActiveSessionYear();

    const student = await prisma.student.findUnique({
      where: { srNumber: cleanSr },
      include: {
        academicSessions: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!student) {
      return { success: false, error: `Student with S.R. No "${cleanSr}" not found.` };
    }

    if (student.recordStatus === "TC_ISSUED") {
      return {
        success: false,
        error: "This student's Transfer Certificate has been issued. Their academic record is permanently frozen in the TC Register and cannot be modified.",
      };
    }

    const canonicalYear = normalizeSessionYear(sessionYear, activeDefaultSession);
    const canonicalClass = resolveCanonicalClassName(className || student.currentClass || "Class 9");

    // Resolve exact target AcademicSession (never blindly overwrite sessions[0] when sessionYear/className given!)
    let targetSession = academicSessionId
      ? student.academicSessions.find((s) => s.id === academicSessionId)
      : sessionYear
      ? student.academicSessions.find(
          (s) =>
            areSessionsEqual(s.sessionYear, canonicalYear) &&
            (!className || resolveClassIndex(s.className) === resolveClassIndex(canonicalClass))
        ) || student.academicSessions.find((s) => areSessionsEqual(s.sessionYear, canonicalYear))
      : student.academicSessions[0];

    if (!targetSession) {
      targetSession = await prisma.academicSession.create({
        data: {
          studentSrNumber: cleanSr,
          sessionYear: canonicalYear,
          className: canonicalClass,
          resultStatus: "ENROLLED",
        },
      });
    }

    const sessionId = targetSession.id;

    const existingSkill = await prisma.softSkill.findFirst({
      where: {
        academicSessionId: sessionId,
        skillName: cleanSkill,
        term: cleanTerm,
      },
    });

    let savedSkill = null;
    if (!cleanGrade) {
      if (existingSkill) {
        await prisma.softSkill.delete({ where: { id: existingSkill.id } });
      }
    } else if (existingSkill) {
      savedSkill = await prisma.softSkill.update({
        where: { id: existingSkill.id },
        data: {
          grade: cleanGrade,
          remarks: remarks !== undefined ? remarks : existingSkill.remarks,
        },
      });
    } else {
      savedSkill = await prisma.softSkill.create({
        data: {
          academicSessionId: sessionId,
          skillName: cleanSkill,
          term: cleanTerm,
          grade: cleanGrade,
          remarks: remarks ?? null,
        },
      });
    }

    await logEditAction(cleanSr, "REPORT_CARD_INLINE_EDIT", {
      skillName: cleanSkill,
      term: cleanTerm,
      grade: cleanGrade || "(Cleared)",
      sessionId,
      timestamp: new Date().toISOString(),
    });

    revalidatePath(`/students/${encodeURIComponent(cleanSr)}`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/class-ix`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/mid-levels`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/lower-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-cards/pre-primary`);
    revalidatePath(`/students/${encodeURIComponent(cleanSr)}/report-card`);

    return {
      success: true,
      data: savedSkill,
    };
  } catch (error: unknown) {
    console.error("Failed to update student soft skill / project grade:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update project grade.",
    };
  }
}
