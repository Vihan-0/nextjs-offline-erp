"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { verifyDirectorSession } from "./auth";
import { recordAuditLogAction } from "./audit";
import { getStudentPendingFeeSummary } from "./feeActions";
import { getSchoolSettings } from "@/lib/schoolSettings";
import { computeFeeProfileLedger, roundCurrency } from "@/lib/feeLedger";
import { formatStudentFullName } from "@/lib/studentName";
import {
  areSessionsEqual,
  evaluateMarkForAggregate,
  getNextClassInHierarchy,
  normalizeSessionYear,
  resolveCanonicalClassName,
  resolveClassIndex,
} from "@/lib/classHierarchy";

export type PromotionDecision = "PROMOTED" | "DETAINED" | "PASSED_OUT" | "SKIP";

export interface PromotionStudentCandidate {
  srNumber: string;
  studentName: string;
  rollNumber: string;
  fatherName: string;
  currentClass: string;
  sessionYear: string;
  existingResultStatus: string;
  existingPromotedTo: string | null;
  annualPercentage: number | null;
  evaluatedSubjectsCount: number;
  attendanceDisplay: string;
  pendingFeeBalance: number;
  overdueMonthsCount: number;
  recommendedDecision: PromotionDecision;
  nextClass: string | null;
}

export interface PromotionBatchDataResult {
  success: boolean;
  error?: string;
  sourceSessionYear: string;
  sourceClass: string;
  nextClass: string | null;
  isDirector: boolean;
  candidates: PromotionStudentCandidate[];
}

export interface StudentPromotionDecisionInput {
  srNumber: string;
  studentName?: string;
  decision: PromotionDecision;
  targetClass?: string | null;
}

export interface ExecuteClassPromotionPayload {
  sourceSessionYear: string;
  sourceClass: string;
  targetSessionYear: string;
  carryForwardFeeArrears: boolean;
  submittedBy?: string;
  decisions: StudentPromotionDecisionInput[];
}

/**
 * Loads all active (APPROVED) students in (sourceSessionYear, sourceClass) with
 * their evaluated annual percentage, pass/detain recommendation (>=33%), attendance,
 * and live pending fee arrears.
 */
export async function getPromotionBatchDataAction(
  sourceSessionYear: string,
  sourceClass: string
): Promise<PromotionBatchDataResult> {
  try {
    const canonicalYear = normalizeSessionYear(sourceSessionYear);
    const canonicalClass = resolveCanonicalClassName(sourceClass);
    const targetClassIdx = resolveClassIndex(canonicalClass);
    const nextClass = getNextClassInHierarchy(canonicalClass);

    const [isDirector, students] = await Promise.all([
      verifyDirectorSession(),
      prisma.student.findMany({
        where: {
          recordStatus: "APPROVED",
        },
        include: {
          parents: true,
          academicSessions: {
            include: {
              marks: true,
            },
          },
        },
        orderBy: { srNumber: "asc" },
      }),
    ]);

    const matchingPairs = students
      .map((student) => {
        const sess = student.academicSessions.find(
          (s) =>
            areSessionsEqual(s.sessionYear, canonicalYear) &&
            resolveClassIndex(s.className) === targetClassIdx
        );
        return sess ? { student, sess } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const candidates: PromotionStudentCandidate[] = await Promise.all(
      matchingPairs.map(async ({ student, sess }) => {
        // Compute overall evaluated percentage using strict AB/0 denominator integrity
        let totalObtained = 0;
        let totalMax = 0;
        let evaluatedSubjectsCount = 0;

        for (const m of sess.marks) {
          const maxM =
            m.totalMaxMarks && m.totalMaxMarks > 0
              ? m.totalMaxMarks
              : m.writtenMaxMarks && m.writtenMaxMarks > 0
              ? m.writtenMaxMarks
              : 100;
          const evalRes = evaluateMarkForAggregate(m.totalMarksObtained, m.grade, maxM);
          if (evalRes.counted) {
            totalObtained += evalRes.obtained;
            totalMax += evalRes.max;
            evaluatedSubjectsCount += 1;
          }
        }

        const annualPercentage =
          totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : null;

        const annPresent = sess.annualAttendance ?? sess.totalMeetingsPresent ?? null;
        const annTotal = sess.annualTotalDays ?? sess.totalMeetings ?? null;
        const attendanceDisplay =
          sess.attendanceAnnual ||
          (annPresent !== null && annTotal !== null && annTotal > 0
            ? `${annPresent}/${annTotal} (${Math.round((annPresent / annTotal) * 100)}%)`
            : "—");

        const feeSummary = await getStudentPendingFeeSummary(student.srNumber);

        let recommendedDecision: PromotionDecision = "PROMOTED";
        if (annualPercentage !== null && annualPercentage < 33) {
          recommendedDecision = "DETAINED";
        } else if (!nextClass) {
          // Class 12 graduating cohort
          recommendedDecision = "PASSED_OUT";
        }

        const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");

        return {
          srNumber: student.srNumber,
          studentName: formatStudentFullName(student.firstName, student.middleName, student.lastName),
          rollNumber: sess.rollNumber || "—",
          fatherName: father ? `${father.firstName} ${father.lastName}`.trim() : "—",
          currentClass: sess.className,
          sessionYear: sess.sessionYear,
          existingResultStatus: sess.resultStatus || "ENROLLED",
          existingPromotedTo: sess.promotedToClass || null,
          annualPercentage,
          evaluatedSubjectsCount,
          attendanceDisplay,
          pendingFeeBalance: feeSummary.totalPendingBalance,
          overdueMonthsCount: feeSummary.overdueMonthsCount,
          recommendedDecision,
          nextClass,
        };
      })
    );

    return {
      success: true,
      sourceSessionYear: canonicalYear,
      sourceClass: canonicalClass,
      nextClass,
      isDirector,
      candidates,
    };
  } catch (error: unknown) {
    console.error("Failed to fetch promotion batch data:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load promotion cohort.",
      sourceSessionYear,
      sourceClass,
      nextClass: getNextClassInHierarchy(sourceClass),
      isDirector: false,
      candidates: [],
    };
  }
}

/**
 * Shared transactional promotion executor used by BOTH Director direct execution
 * and Director approval of a staff-staged PROMOTE_BATCH request in editRequestActions.ts.
 */
export async function applyPromotionBatchInsideTx(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  payload: ExecuteClassPromotionPayload
): Promise<{
  promotedCount: number;
  detainedCount: number;
  passedOutCount: number;
  arrearsCarriedCount: number;
  affectedSrNumbers: string[];
}> {
  const canonicalSourceYear = normalizeSessionYear(payload.sourceSessionYear);
  const canonicalSourceClass = resolveCanonicalClassName(payload.sourceClass);
  const canonicalTargetYear = normalizeSessionYear(payload.targetSessionYear);
  const defaultNextClass = getNextClassInHierarchy(canonicalSourceClass);
  const settings = await getSchoolSettings();

  let promotedCount = 0;
  let detainedCount = 0;
  let passedOutCount = 0;
  let arrearsCarriedCount = 0;
  const affectedSrNumbers: string[] = [];

  for (const item of payload.decisions) {
    if (!item.srNumber || item.decision === "SKIP") continue;
    const cleanSr = item.srNumber.trim().toUpperCase();

    const student = await tx.student.findUnique({
      where: { srNumber: cleanSr },
      include: {
        academicSessions: true,
        feeProfiles: {
          include: { payments: true },
        },
      },
    });

    if (!student || student.recordStatus !== "APPROVED") {
      continue;
    }

    const closingSession = student.academicSessions.find((s) =>
      areSessionsEqual(s.sessionYear, canonicalSourceYear)
    );
    if (!closingSession) continue;

    // Compute closing-session unpaid fee balance for optional carry-forward
    let closingPendingArrears = 0;
    const closingFeeProfile = student.feeProfiles.find((fp) =>
      areSessionsEqual(fp.sessionYear, canonicalSourceYear)
    );
    if (payload.carryForwardFeeArrears && closingFeeProfile) {
      const ledger = computeFeeProfileLedger(
        {
          sessionYear: closingFeeProfile.sessionYear,
          baseMonthlyFee: closingFeeProfile.baseMonthlyFee,
          netMonthlyFee: closingFeeProfile.netMonthlyFee,
          openingArrears: closingFeeProfile.openingArrears,
          lateFeeRatePerMonth: closingFeeProfile.lateFeeRatePerMonth,
        },
        closingFeeProfile.payments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          monthCovered: p.monthCovered,
          installmentNumber: p.installmentNumber,
          installmentPaid: p.installmentPaid,
          lateFeeFine: p.lateFeeFine,
          totalPaid: p.totalPaid,
          status: p.status,
          paymentDate: p.paymentDate,
        })),
        settings
      );
      closingPendingArrears = roundCurrency(Math.max(0, ledger.totalPendingBalance));
    }

    if (item.decision === "PROMOTED") {
      const targetClass = resolveCanonicalClassName(
        item.targetClass?.trim() || defaultNextClass || canonicalSourceClass
      );

      // 1. Mark closing session PROMOTED
      await tx.academicSession.update({
        where: { id: closingSession.id },
        data: {
          resultStatus: "PROMOTED",
          promotedToClass: targetClass,
        },
      });

      // 2. Upsert next-year AcademicSession as ENROLLED
      await tx.academicSession.upsert({
        where: {
          studentSrNumber_sessionYear: {
            studentSrNumber: cleanSr,
            sessionYear: canonicalTargetYear,
          },
        },
        update: {
          className: targetClass,
          resultStatus: "ENROLLED",
          promotedToClass: null,
        },
        create: {
          studentSrNumber: cleanSr,
          sessionYear: canonicalTargetYear,
          className: targetClass,
          resultStatus: "ENROLLED",
        },
      });

      // 3. Advance Student.currentClass
      await tx.student.update({
        where: { srNumber: cleanSr },
        data: { currentClass: targetClass },
      });

      // 4. Carry forward fee arrears into target session fee profile if requested
      if (payload.carryForwardFeeArrears && closingFeeProfile) {
        await tx.studentFeeProfile.upsert({
          where: {
            studentSrNumber_sessionYear: {
              studentSrNumber: cleanSr,
              sessionYear: canonicalTargetYear,
            },
          },
          update: {
            className: targetClass,
            openingArrears: closingPendingArrears,
          },
          create: {
            studentSrNumber: cleanSr,
            sessionYear: canonicalTargetYear,
            className: targetClass,
            baseMonthlyFee: closingFeeProfile.baseMonthlyFee,
            hasConcession: closingFeeProfile.hasConcession,
            concessionType: closingFeeProfile.concessionType,
            concessionPercentage: closingFeeProfile.concessionPercentage,
            concessionAmount: closingFeeProfile.concessionAmount,
            concessionReason: closingFeeProfile.concessionReason,
            netMonthlyFee: closingFeeProfile.netMonthlyFee,
            openingArrears: closingPendingArrears,
            lateFeeRatePerMonth: closingFeeProfile.lateFeeRatePerMonth,
            feeRemarks: closingFeeProfile.feeRemarks,
          },
        });
        if (closingPendingArrears > 0) arrearsCarriedCount++;
      }

      promotedCount++;
      affectedSrNumbers.push(cleanSr);
    } else if (item.decision === "DETAINED") {
      const repeatClass = canonicalSourceClass;

      // 1. Mark closing session DETAINED
      await tx.academicSession.update({
        where: { id: closingSession.id },
        data: {
          resultStatus: "DETAINED",
          promotedToClass: repeatClass,
        },
      });

      // 2. Upsert next-year AcademicSession in the SAME class as ENROLLED
      await tx.academicSession.upsert({
        where: {
          studentSrNumber_sessionYear: {
            studentSrNumber: cleanSr,
            sessionYear: canonicalTargetYear,
          },
        },
        update: {
          className: repeatClass,
          resultStatus: "ENROLLED",
          promotedToClass: null,
        },
        create: {
          studentSrNumber: cleanSr,
          sessionYear: canonicalTargetYear,
          className: repeatClass,
          resultStatus: "ENROLLED",
        },
      });

      // 3. Keep Student.currentClass on repeatClass
      await tx.student.update({
        where: { srNumber: cleanSr },
        data: { currentClass: repeatClass },
      });

      // 4. Carry forward fee arrears if requested
      if (payload.carryForwardFeeArrears && closingFeeProfile) {
        await tx.studentFeeProfile.upsert({
          where: {
            studentSrNumber_sessionYear: {
              studentSrNumber: cleanSr,
              sessionYear: canonicalTargetYear,
            },
          },
          update: {
            className: repeatClass,
            openingArrears: closingPendingArrears,
          },
          create: {
            studentSrNumber: cleanSr,
            sessionYear: canonicalTargetYear,
            className: repeatClass,
            baseMonthlyFee: closingFeeProfile.baseMonthlyFee,
            hasConcession: closingFeeProfile.hasConcession,
            concessionType: closingFeeProfile.concessionType,
            concessionPercentage: closingFeeProfile.concessionPercentage,
            concessionAmount: closingFeeProfile.concessionAmount,
            concessionReason: closingFeeProfile.concessionReason,
            netMonthlyFee: closingFeeProfile.netMonthlyFee,
            openingArrears: closingPendingArrears,
            lateFeeRatePerMonth: closingFeeProfile.lateFeeRatePerMonth,
            feeRemarks: closingFeeProfile.feeRemarks,
          },
        });
        if (closingPendingArrears > 0) arrearsCarriedCount++;
      }

      detainedCount++;
      affectedSrNumbers.push(cleanSr);
    } else if (item.decision === "PASSED_OUT") {
      // 1. Mark closing session PASSED_OUT
      await tx.academicSession.update({
        where: { id: closingSession.id },
        data: {
          resultStatus: "PASSED_OUT",
          promotedToClass: "Passed Out",
        },
      });

      // 2. Move scholar to PASSED_OUT archive (excluded from active rosters/fees)
      await tx.student.update({
        where: { srNumber: cleanSr },
        data: { recordStatus: "PASSED_OUT" },
      });

      passedOutCount++;
      affectedSrNumbers.push(cleanSr);
    }
  }

  return {
    promotedCount,
    detainedCount,
    passedOutCount,
    arrearsCarriedCount,
    affectedSrNumbers,
  };
}

/**
 * Executes a class-level year-end Promotion / Detention / Pass-Out batch.
 * - Director: executes atomically inside prisma.$transaction and logs AuditLog.
 * - Non-Director staff: stages a PROMOTE_BATCH StudentEditRequest for Director approval on /approvals.
 */
export async function executeClassPromotionAction(payload: ExecuteClassPromotionPayload) {
  try {
    const actionable = (payload.decisions || []).filter((d) => d.decision !== "SKIP");
    if (actionable.length === 0) {
      return { success: false, error: "Select at least one scholar to Promote, Detain, or Pass Out." };
    }

    const canonicalSourceYear = normalizeSessionYear(payload.sourceSessionYear);
    const canonicalTargetYear = normalizeSessionYear(payload.targetSessionYear);
    const canonicalSourceClass = resolveCanonicalClassName(payload.sourceClass);

    const needsTargetSession = actionable.some(
      (d) => d.decision === "PROMOTED" || d.decision === "DETAINED"
    );
    if (needsTargetSession && areSessionsEqual(canonicalSourceYear, canonicalTargetYear)) {
      return {
        success: false,
        error: "Target Academic Session must be different from the Source Session when promoting or detaining scholars.",
      };
    }

    const isDirector = await verifyDirectorSession();

    if (!isDirector) {
      // Maker-Checker Staging Path: create a PROMOTE_BATCH request anchored on the first scholar
      const anchorSr = actionable[0].srNumber.trim().toUpperCase();
      const promotedCount = actionable.filter((d) => d.decision === "PROMOTED").length;
      const detainedCount = actionable.filter((d) => d.decision === "DETAINED").length;
      const passedOutCount = actionable.filter((d) => d.decision === "PASSED_OUT").length;

      const staged = await prisma.studentEditRequest.create({
        data: {
          studentSrNumber: anchorSr,
          changeType: "PROMOTE_BATCH",
          submittedBy: payload.submittedBy?.trim() || "Staff Faculty",
          status: "PENDING",
          proposedData: JSON.stringify({
            _editType: "PROMOTE_BATCH",
            sourceSessionYear: canonicalSourceYear,
            sourceClass: canonicalSourceClass,
            targetSessionYear: canonicalTargetYear,
            carryForwardFeeArrears: payload.carryForwardFeeArrears,
            summary: `${promotedCount} Promoted, ${detainedCount} Detained, ${passedOutCount} Passed Out (${actionable.length} scholars)`,
            promotedCount,
            detainedCount,
            passedOutCount,
            decisions: actionable,
          }),
        },
      });

      revalidatePath("/approvals");
      revalidatePath("/director-dashboard");
      revalidatePath("/promotions");
      revalidatePath("/");

      return {
        success: true,
        staged: true,
        requestId: staged.id,
        message: `Promotion batch for ${canonicalSourceClass} (${actionable.length} scholar${actionable.length === 1 ? "" : "s"}) submitted for Director approval on /approvals.`,
      };
    }

    // Director Direct Atomic Execution Path
    const summary = await prisma.$transaction(async (tx) => {
      return await applyPromotionBatchInsideTx(tx, {
        ...payload,
        sourceSessionYear: canonicalSourceYear,
        sourceClass: canonicalSourceClass,
        targetSessionYear: canonicalTargetYear,
        decisions: actionable,
      });
    });

    if (summary.affectedSrNumbers.length > 0) {
      await recordAuditLogAction({
        actionType: "PROMOTE_BATCH",
        studentSrNumber: summary.affectedSrNumbers[0],
        prefix: "PRM",
        details: {
          sourceSessionYear: canonicalSourceYear,
          sourceClass: canonicalSourceClass,
          targetSessionYear: canonicalTargetYear,
          carryForwardFeeArrears: payload.carryForwardFeeArrears,
          promotedCount: summary.promotedCount,
          detainedCount: summary.detainedCount,
          passedOutCount: summary.passedOutCount,
          arrearsCarriedCount: summary.arrearsCarriedCount,
          scholars: summary.affectedSrNumbers,
          executedBy: "Director (Executive Key)",
          timestamp: new Date().toISOString(),
        },
      });
    }

    revalidatePath("/promotions");
    revalidatePath("/directory");
    revalidatePath("/registers/data-entry");
    revalidatePath("/fees");
    revalidatePath("/tc-register");
    revalidatePath("/director-dashboard");
    revalidatePath("/approvals");
    revalidatePath("/");

    summary.affectedSrNumbers.forEach((sr) => {
      const enc = encodeURIComponent(sr);
      revalidatePath(`/students/${enc}`);
      revalidatePath(`/students/${enc}/sr-back-page`);
      revalidatePath(`/students/${enc}/report-cards/pre-primary`);
      revalidatePath(`/students/${enc}/report-cards/lower-primary`);
      revalidatePath(`/students/${enc}/report-cards/mid-levels`);
      revalidatePath(`/students/${enc}/report-cards/class-ix`);
      revalidatePath(`/students/${enc}/transfer-certificate`);
    });

    return {
      success: true,
      staged: false,
      summary,
      message: `Batch executed for ${canonicalSourceClass}: ${summary.promotedCount} Promoted, ${summary.detainedCount} Detained, ${summary.passedOutCount} Passed Out${
        payload.carryForwardFeeArrears ? ` (${summary.arrearsCarriedCount} fee arrears carried forward)` : ""
      }.`,
    };
  } catch (error: unknown) {
    console.error("Failed to execute class promotion batch:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to execute class promotion batch.",
    };
  }
}
