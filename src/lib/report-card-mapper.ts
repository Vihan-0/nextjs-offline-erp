import prisma from "@/lib/prisma";

export type StandardTermKey = "ut1" | "halfYearly" | "ut2" | "annual";

/**
 * Normalizes varied exam type strings into standard term keys for dynamic report card column mapping.
 */
export function mapExamTypeToTermKey(examType: string): StandardTermKey | null {
  if (!examType) return null;
  const clean = examType.trim().toUpperCase();

  // Unit Test 2 / Assessment 2 / Term 3 (check before generic Term 2 / 2!)
  if (
    clean === "UT2" ||
    clean === "UT 2" ||
    clean === "UT-2" ||
    clean === "UNIT TEST 2" ||
    clean === "UNIT TEST-2" ||
    clean === "UNIT TEST - 2" ||
    clean === "ASSESSMENT 2" ||
    clean === "ASSESSMENT-2" ||
    clean === "ASS 2" ||
    clean === "ASS2" ||
    clean === "TERM 3" ||
    clean === "TERM III" ||
    clean === "TERM-3" ||
    clean === "TERM-III"
  ) {
    return "ut2";
  }

  // Unit Test 1 / Assessment 1 / Term 1
  if (
    clean === "UT1" ||
    clean === "UT 1" ||
    clean === "UT-1" ||
    clean === "UNIT TEST 1" ||
    clean === "UNIT TEST-1" ||
    clean === "UNIT TEST - 1" ||
    clean === "ASSESSMENT 1" ||
    clean === "ASSESSMENT-1" ||
    clean === "ASS 1" ||
    clean === "ASS1" ||
    clean === "TERM 1" ||
    clean === "TERM I" ||
    clean === "TERM-1" ||
    clean === "TERM-I"
  ) {
    return "ut1";
  }

  // Half Yearly / Mid Term / Term 2
  if (
    clean === "HALF YEARLY" ||
    clean === "HALF-YEARLY" ||
    clean === "HALFYEARLY" ||
    clean === "HY" ||
    clean === "MID TERM" ||
    clean === "MID-TERM" ||
    clean === "TERM 2" ||
    clean === "TERM II" ||
    clean === "TERM-2" ||
    clean === "TERM-II"
  ) {
    return "halfYearly";
  }

  // Annual Exam / Final / Term 4
  if (
    clean === "ANNUAL" ||
    clean === "ANNUAL EXAM" ||
    clean === "ANNUAL-EXAM" ||
    clean === "FINAL" ||
    clean === "FINAL EXAM" ||
    clean === "YEARLY" ||
    clean === "TERM 4" ||
    clean === "TERM IV" ||
    clean === "TERM-4" ||
    clean === "TERM-IV"
  ) {
    return "annual";
  }

  // Substring matching as fallback (order matters: check UT2/TEST 2/ASSESSMENT 2 BEFORE HALF/TERM 2)
  if (clean.includes("UT2") || clean.includes("UT 2") || clean.includes("TEST 2") || clean.includes("ASSESSMENT 2") || clean.includes("TERM 3") || clean.includes("TERM III")) return "ut2";
  if (clean.includes("UT1") || clean.includes("UT 1") || clean.includes("TEST 1") || clean.includes("ASSESSMENT 1") || clean.includes("TERM 1") || clean.includes("TERM I")) return "ut1";
  if (clean.includes("HALF") || clean.includes("HY") || clean.includes("MID") || clean.includes("TERM 2") || clean.includes("TERM II")) return "halfYearly";
  if (clean.includes("ANNUAL") || clean.includes("FINAL") || clean.includes("YEARLY") || clean.includes("TERM 4") || clean.includes("TERM IV")) return "annual";

  return null;
}

/**
 * Standardizes human-readable exam names for database storage.
 */
export function normalizeCanonicalExamType(examType: string): string {
  const termKey = mapExamTypeToTermKey(examType);
  switch (termKey) {
    case "ut1":
      return "Unit Test 1";
    case "halfYearly":
      return "Half Yearly";
    case "ut2":
      return "Unit Test 2";
    case "annual":
      return "Annual";
    default:
      return examType.trim();
  }
}

/**
 * Calculates standard letter grade from percentage (CBSE/ICSE scale).
 * Eliminates floating-point boundary gaps by checking descending >= thresholds cleanly.
 */
export function calculateGradeFromPercentage(percentage: number): string {
  if (isNaN(percentage) || percentage === null || percentage === undefined) return "—";
  if (percentage >= 91) return "A1";
  if (percentage >= 81) return "A2";
  if (percentage >= 71) return "B1";
  if (percentage >= 61) return "B2";
  if (percentage >= 51) return "C1";
  if (percentage >= 41) return "C2";
  if (percentage >= 33) return "D";
  if (percentage >= 21) return "E1";
  return "E2";
}

/**
 * Calculates letter grade from marks obtained and max marks.
 */
export function calculateGradeFromScore(
  obtained: number | string | null | undefined,
  max: number | string | null | undefined
): string {
  if (obtained === null || obtained === undefined || obtained === "") return "";
  const numObtained = typeof obtained === "number" ? obtained : parseFloat(String(obtained));
  const numMax = typeof max === "number" ? max : parseFloat(String(max || 100));

  if (isNaN(numObtained) || isNaN(numMax) || numMax <= 0) return "";
  const pct = (numObtained / numMax) * 100;
  return calculateGradeFromPercentage(pct);
}

/**
 * Maps raw database subject names (e.g., "Physics", "Chemistry", "Mathematics- I", "English Lang.")
 * to the exact target subject names used in a specific report card template.
 */
export function resolveCanonicalSubject(rawSubj: string, targetSubjects: string[]): string {
  if (!rawSubj) return "";
  const cleanRaw = rawSubj.trim();
  const lowerRaw = cleanRaw.toLowerCase();

  // 1. Direct exact or case-insensitive match
  const exact = targetSubjects.find((s) => s.toLowerCase() === lowerRaw);
  if (exact) return exact;

  // 2. Specialized Aliases for Mid-Levels & Senior Wing (Class IX-XII)
  if (lowerRaw.includes("english lang") || lowerRaw === "eng lang" || lowerRaw === "english grammar") {
    const lang = targetSubjects.find((s) => s.toLowerCase().includes("english lang"));
    if (lang) return lang;
    const eng = targetSubjects.find((s) => s.toLowerCase() === "english");
    if (eng) return eng;
  }
  if (lowerRaw.includes("english lit") || lowerRaw === "eng lit" || lowerRaw === "english" || lowerRaw === "eng") {
    const lit = targetSubjects.find((s) => s.toLowerCase().includes("english lit") || s.toLowerCase() === "english");
    if (lit) return lit;
  }

  if (lowerRaw.includes("hindi lang") || lowerRaw === "hin lang" || lowerRaw === "hindi grammar") {
    const lang = targetSubjects.find((s) => s.toLowerCase().includes("hindi lang"));
    if (lang) return lang;
    const hin = targetSubjects.find((s) => s.toLowerCase() === "hindi");
    if (hin) return hin;
  }
  if (lowerRaw.includes("hindi lit") || lowerRaw === "hin lit" || lowerRaw === "hindi" || lowerRaw === "hin") {
    const lit = targetSubjects.find((s) => s.toLowerCase().includes("hindi lit") || s.toLowerCase() === "hindi");
    if (lit) return lit;
  }

  if (lowerRaw === "mathematics- i" || lowerRaw === "maths-i" || lowerRaw === "maths-1" || lowerRaw === "math-i" || lowerRaw === "mathematics-i") {
    const m = targetSubjects.find(
      (s) =>
        s.toLowerCase().includes("mathematics- i") ||
        s.toLowerCase().includes("maths-i") ||
        s.toLowerCase() === "maths/home science" ||
        s.toLowerCase() === "mathematics"
    );
    if (m) return m;
  }
  if (lowerRaw === "mathematics- ii" || lowerRaw === "maths-ii" || lowerRaw === "maths-2" || lowerRaw === "math-ii" || lowerRaw === "mathematics-ii") {
    const m = targetSubjects.find(
      (s) =>
        s.toLowerCase().includes("mathematics- ii") ||
        s.toLowerCase().includes("maths-ii") ||
        s.toLowerCase() === "maths/home science" ||
        s.toLowerCase() === "mathematics"
    );
    if (m) return m;
  }
  if (lowerRaw === "maths" || lowerRaw === "math" || lowerRaw === "mathematics" || lowerRaw === "maths logic" || lowerRaw === "home science") {
    const m = targetSubjects.find(
      (s) =>
        s.toLowerCase() === "mathematics" ||
        s.toLowerCase() === "maths/home science" ||
        s.toLowerCase() === "mathematics- i"
    );
    if (m) return m;
  }

  // Science split (Physics, Chemistry, Biology -> SCIENCE on Class IX-XII)
  if (lowerRaw === "physics" || lowerRaw === "chemistry" || lowerRaw === "biology" || lowerRaw === "science" || lowerRaw === "gen sci") {
    const exactBranch = targetSubjects.find((s) => s.toLowerCase() === lowerRaw);
    if (exactBranch) return exactBranch;
    const sc = targetSubjects.find((s) => s.toLowerCase() === "science");
    if (sc) return sc;
  }

  // Social Science split (History & Civics + Geography -> SOCIAL SCIENCE on Class IX-XII)
  if (lowerRaw === "history" || lowerRaw === "hist" || lowerRaw.includes("history & civics") || lowerRaw === "civics") {
    const h = targetSubjects.find((s) => s.toLowerCase().includes("history") || s.toLowerCase() === "social science");
    if (h) return h;
  }
  if (lowerRaw === "geography" || lowerRaw === "geo" || lowerRaw === "economics" || lowerRaw === "social science" || lowerRaw === "sst") {
    const g = targetSubjects.find((s) => s.toLowerCase().includes("geography") || s.toLowerCase() === "social science");
    if (g) return g;
  }

  if (lowerRaw === "g.k" || lowerRaw === "gk" || lowerRaw === "g.k." || lowerRaw === "g.knowledge" || lowerRaw === "general knowledge") {
    const gk = targetSubjects.find((s) => s.toLowerCase().includes("knowledge") || s.toLowerCase().includes("g.k"));
    if (gk) return gk;
  }
  if (lowerRaw === "sanskrit" || lowerRaw === "sans" || lowerRaw === "skt") {
    const sk = targetSubjects.find((s) => s.toLowerCase().includes("sanskrit"));
    if (sk) return sk;
  }
  if (lowerRaw === "computer" || lowerRaw === "computers" || lowerRaw === "it" || lowerRaw === "commerce" || lowerRaw === "art") {
    const exactMatch = targetSubjects.find((s) => s.toLowerCase() === lowerRaw);
    if (exactMatch) return exactMatch;
    const cp = targetSubjects.find(
      (s) => s.toLowerCase().includes("computer") || s.toLowerCase().includes("commerce") || s.toLowerCase().includes("art")
    );
    if (cp) return cp;
  }

  // 3. Substring matching fallback
  const sub = targetSubjects.find(
    (s) => s.toLowerCase().includes(lowerRaw) || lowerRaw.includes(s.toLowerCase())
  );
  if (sub) return sub;

  return cleanRaw;
}

export interface LiveSubjectMarkRow {
  ut1?: number | string;
  halfYearly?: number | string;
  ut2?: number | string;
  annual?: number | string;
  grandTotal?: number | string;
  grade?: string;
}

interface TermBucket {
  seenRawSubjects: Set<string>;
  sumObtained: number;
  sumMax: number;
  numericCount: number;
  absentCount: number;
  totalCount: number;
}

/**
 * Fetches all live marks for a student scoped to their active session,
 * mapping all exam terms, preserving AB/ML codes, and cleanly aggregating split
 * register components (e.g., Physics+Chemistry+Biology -> SCIENCE, Maths-I+II -> MATHS,
 * History & Civics + Geography -> SOCIAL SCIENCE) without dropping or overwriting each other.
 */
export async function fetchLiveSubjectMarks(
  studentSrNumber: string,
  targetSubjects: string[],
  academicSessionId?: string,
  examMaxByTerm: Record<StandardTermKey, number> = {
    ut1: 30,
    halfYearly: 70,
    ut2: 30,
    annual: 70,
  }
): Promise<Record<string, LiveSubjectMarkRow>> {
  const cleanSr = studentSrNumber.trim().toUpperCase();

  const marks = await prisma.mark.findMany({
    where: {
      academicSession: {
        studentSrNumber: cleanSr,
        ...(academicSessionId ? { id: academicSessionId } : {}),
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const subjectMap: Record<string, LiveSubjectMarkRow> = {};
  const buckets: Record<string, Record<StandardTermKey, TermBucket>> = {};

  const ensureSubject = (subj: string) => {
    if (!subjectMap[subj]) {
      subjectMap[subj] = {
        ut1: "",
        halfYearly: "",
        ut2: "",
        annual: "",
        grandTotal: "",
        grade: "",
      };
    }
    if (!buckets[subj]) {
      const makeBucket = (): TermBucket => ({
        seenRawSubjects: new Set<string>(),
        sumObtained: 0,
        sumMax: 0,
        numericCount: 0,
        absentCount: 0,
        totalCount: 0,
      });
      buckets[subj] = {
        ut1: makeBucket(),
        halfYearly: makeBucket(),
        ut2: makeBucket(),
        annual: makeBucket(),
      };
    }
  };

  targetSubjects.forEach(ensureSubject);

  // First pass: deduplicate by (rawSubjectName, termKey) keeping newest record,
  // while aggregating distinct split components that resolve to the same canonical target subject.
  marks.forEach((mark) => {
    const resolvedSubject = resolveCanonicalSubject(mark.subjectName, targetSubjects);
    if (!resolvedSubject) return;
    ensureSubject(resolvedSubject);

    const termKey = mapExamTypeToTermKey(mark.examType);
    if (!termKey) return;

    const bucket = buckets[resolvedSubject][termKey];
    const rawKey = mark.subjectName.trim().toLowerCase();

    // If an exact canonical subject record (e.g., direct Class IX edit for "SCIENCE") already exists,
    // prefer it over split Format C components (or avoid double counting duplicates of the same rawSubjectName).
    if (bucket.seenRawSubjects.has(rawKey)) return;
    const isExactCanonical = rawKey === resolvedSubject.toLowerCase();
    if (bucket.seenRawSubjects.has(resolvedSubject.toLowerCase()) && !isExactCanonical) {
      return;
    }

    const score =
      mark.totalMarksObtained ??
      (mark.writtenMarksObtained !== null && mark.writtenMarksObtained !== undefined
        ? mark.writtenMarksObtained + (mark.oralMarksObtained || 0)
        : null);

    const gradeUpper = (mark.grade || "").trim().toUpperCase();
    const isAbsent = score === null && (gradeUpper === "AB" || gradeUpper === "ABSENT");
    const isLeave = score === null && (gradeUpper === "ML" || gradeUpper === "LEAVE");

    if (score === null && !isAbsent && !isLeave) {
      return;
    }

    // If exact canonical appears after split components (shouldn't happen because updatedAt desc,
    // unless split was edited later), keep newest exact canonical only if nothing recorded yet
    bucket.seenRawSubjects.add(rawKey);
    const defaultMax = examMaxByTerm[termKey];
    const componentMax = mark.totalMaxMarks && mark.totalMaxMarks > 0 ? mark.totalMaxMarks : defaultMax;

    if (score !== null && !isNaN(score)) {
      bucket.sumObtained += score;
      bucket.sumMax += componentMax;
      bucket.numericCount += 1;
      bucket.totalCount += 1;
    } else if (isAbsent) {
      bucket.sumMax += componentMax;
      bucket.absentCount += 1;
      bucket.totalCount += 1;
    } else if (isLeave) {
      bucket.totalCount += 1;
    }

    if (mark.grade && (!subjectMap[resolvedSubject].grade || subjectMap[resolvedSubject].grade === "")) {
      subjectMap[resolvedSubject].grade = mark.grade;
    }
  });

  // Finalize aggregated values per (subject, term)
  for (const subj of Object.keys(buckets)) {
    (["ut1", "halfYearly", "ut2", "annual"] as StandardTermKey[]).forEach((termKey) => {
      const b = buckets[subj][termKey];
      if (b.totalCount === 0) return;

      if (b.numericCount === 0) {
        subjectMap[subj][termKey] = b.absentCount > 0 ? "AB" : "ML";
        return;
      }

      if (b.seenRawSubjects.size === 1) {
        subjectMap[subj][termKey] = Math.round(b.sumObtained * 10) / 10;
        return;
      }

      // Multiple distinct split subjects (e.g., Physics+Chem+Bio, Maths-I+II, History+Geography)
      const targetMax = examMaxByTerm[termKey];
      if (b.sumMax > 0 && b.sumMax > targetMax * 1.15) {
        // E.g. History (80) + Geography (80) = 160 -> proportionally scale to targetMax (80)
        const scaled = (b.sumObtained / b.sumMax) * targetMax;
        subjectMap[subj][termKey] = Math.round(scaled * 10) / 10;
      } else {
        // E.g. Maths-I (40) + Maths-II (40) = 80, or Physics (27) + Chem (27) + Bio (27) = 81
        const capped = Math.min(b.sumObtained, targetMax);
        subjectMap[subj][termKey] = Math.round(capped * 10) / 10;
      }
    });
  }

  return subjectMap;
}

/**
 * Fetches all live soft skills / project grades / co-scholastic activities for a student,
 * strictly scoped to academicSessionId when provided and ordered updatedAt ASC so newest wins on overlay.
 */
export async function fetchLiveSoftSkills(
  studentSrNumber: string,
  academicSessionId?: string
): Promise<Array<{ skillName: string; term: string; grade: string; remarks: string | null }>> {
  const cleanSr = studentSrNumber.trim().toUpperCase();

  return await prisma.softSkill.findMany({
    where: {
      academicSession: {
        studentSrNumber: cleanSr,
        ...(academicSessionId ? { id: academicSessionId } : {}),
      },
    },
    orderBy: { updatedAt: "asc" },
  });
}
