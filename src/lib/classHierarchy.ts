/**
 * Master Class Hierarchy & Utilities
 *
 * Central source of truth for the school's class progression order,
 * optional retrospective admission suggestion, deterministic promotion helpers,
 * and strict class-to-report-card route mapping.
 */

// ========================================================
// MASTER CLASS HIERARCHY (Ordered: Nursery → Class 12)
// ========================================================

export const MASTER_CLASS_HIERARCHY = [
  "Nursery - PP3",
  "LKG - PP2",
  "UKG - PP1",
  "Class 1",
  "Class 2",
  "Class 3",
  "Class 4",
  "Class 5",
  "Class 6",
  "Class 7",
  "Class 8",
  "Class 9",
  "Class 10",
  "Class 11",
  "Class 12",
] as const;

export type MasterClassName = (typeof MASTER_CLASS_HIERARCHY)[number];

/**
 * Normalization map: maps any legacy or variant class string to
 * its canonical MASTER_CLASS_HIERARCHY index.
 */
const CLASS_NAME_TO_INDEX: Record<string, number> = {};

function addVariants(index: number, ...variants: string[]) {
  for (const v of variants) {
    CLASS_NAME_TO_INDEX[v.toUpperCase().trim()] = index;
  }
}

addVariants(0, "Nursery - PP3", "NURSERY - PP3", "NURSERY", "PP3", "PRE-PRIMARY 3", "PRE PRIMARY 3");
addVariants(1, "LKG - PP2", "LKG", "PP2", "L.K.G", "L.K.G.", "LOWER KG", "LOWER KINDERGARTEN", "PRE-PRIMARY 2", "PRE PRIMARY 2");
addVariants(2, "UKG - PP1", "UKG", "PP1", "U.K.G", "U.K.G.", "UPPER KG", "UPPER KINDERGARTEN", "PRE-PRIMARY 1", "PRE PRIMARY 1");

for (let i = 1; i <= 12; i++) {
  const idx = i + 2;
  const roman = toRoman(i);
  addVariants(
    idx,
    `Class ${i}`,
    `CLASS ${i}`,
    `CLASS ${roman}`,
    `CLASS-${i}`,
    `CLASS-${roman}`,
    `CLASS - ${i}`,
    `CLASS - ${roman}`,
    `${i}`,
    `${roman}`,
    `STD ${i}`,
    `STD ${roman}`,
    `STANDARD ${i}`,
    `STANDARD ${roman}`
  );
}

/** Simple integer to Roman numeral (1-12 range). */
export function toRoman(n: number): string {
  const map: [number, string][] = [
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let result = "";
  let remaining = n;
  for (const [value, numeral] of map) {
    while (remaining >= value) {
      result += numeral;
      remaining -= value;
    }
  }
  return result;
}

// ========================================================
// SESSION & PROGRESSION UTILITIES
// ========================================================

/** Fallback active session constant (prefer SchoolSettings.activeSessionYear on server). */
export const CURRENT_SESSION = "2026-2027";

/**
 * Extract the start year from a session string.
 * Supports "2023-2024", "2023-24", "2023/24", and "2023".
 */
export function parseSessionStartYear(session: string): number | null {
  if (!session) return null;
  const clean = session.trim();

  const match = clean.match(/^(\d{4})\s*[-–/]\s*\d{2,4}$/);
  if (match) return parseInt(match[1], 10);

  const yearMatch = clean.match(/^(\d{4})$/);
  if (yearMatch) return parseInt(yearMatch[1], 10);

  return null;
}

/**
 * Normalizes any session format into canonical "YYYY-YYYY" format.
 */
export function normalizeSessionYear(session?: string | null, fallback: string = CURRENT_SESSION): string {
  if (!session || typeof session !== "string") return fallback;
  const clean = session.trim();
  const start = parseSessionStartYear(clean);
  if (!start) return clean || fallback;
  return `${start}-${start + 1}`;
}

/**
 * Returns the next academic session year (e.g., "2026-2027" -> "2027-2028").
 */
export function getNextSessionYear(sessionYear: string): string {
  const start = parseSessionStartYear(sessionYear);
  if (!start) return CURRENT_SESSION;
  return `${start + 1}-${start + 2}`;
}

/**
 * Builds a descending list of academic session years anchored around the school's active session.
 */
export function getAvailableSessionYears(activeSessionYear: string = CURRENT_SESSION): string[] {
  const start = parseSessionStartYear(activeSessionYear) ?? 2026;
  const years: string[] = [];
  for (let y = start + 1; y >= start - 6; y--) {
    years.push(`${y}-${y + 1}`);
  }
  return years;
}

/**
 * Compares two session strings for equivalence regardless of formatting ("2026-27" === "2026-2027").
 */
export function areSessionsEqual(s1?: string | null, s2?: string | null): boolean {
  if (!s1 || !s2) return false;
  return normalizeSessionYear(s1) === normalizeSessionYear(s2);
}

/**
 * Resolves any class name variant to its canonical index in MASTER_CLASS_HIERARCHY.
 * Returns -1 if not recognized.
 */
export function resolveClassIndex(className: string): number {
  if (!className) return -1;
  const key = className.toUpperCase().trim();
  return CLASS_NAME_TO_INDEX[key] ?? -1;
}

/**
 * Resolves any class name variant to its canonical MASTER_CLASS_HIERARCHY name.
 * Returns the input unchanged if not recognized.
 */
export function resolveCanonicalClassName(className: string): string {
  const idx = resolveClassIndex(className);
  if (idx >= 0 && idx < MASTER_CLASS_HIERARCHY.length) {
    return MASTER_CLASS_HIERARCHY[idx];
  }
  return className;
}

/**
 * Returns the next class in MASTER_CLASS_HIERARCHY, or null if Class 12 (graduating) or unrecognized.
 */
export function getNextClassInHierarchy(className: string): string | null {
  const idx = resolveClassIndex(className);
  if (idx < 0 || idx >= MASTER_CLASS_HIERARCHY.length - 1) {
    return null;
  }
  return MASTER_CLASS_HIERARCHY[idx + 1];
}

/**
 * Optional suggestion helper for retrospective backdated admissions ONLY.
 * Never use this to override a student's actual chronologically latest AcademicSession.
 */
export function calculateCurrentClass(
  admissionClass: string,
  admissionSession: string,
  currentSession: string
): string {
  const admissionIndex = resolveClassIndex(admissionClass);
  if (admissionIndex < 0) return admissionClass;

  const admissionYear = parseSessionStartYear(admissionSession);
  const currentYear = parseSessionStartYear(currentSession);
  if (admissionYear === null || currentYear === null) {
    return MASTER_CLASS_HIERARCHY[admissionIndex];
  }

  const gap = currentYear - admissionYear;
  if (gap <= 0) return MASTER_CLASS_HIERARCHY[admissionIndex];

  const newIndex = Math.min(admissionIndex + gap, MASTER_CLASS_HIERARCHY.length - 1);
  return MASTER_CLASS_HIERARCHY[newIndex];
}

/**
 * Generates an array of all sessions (including intermediate years) from the admission session
 * up to the current session, incrementing the class according to the hierarchy.
 */
export function generateIntermediateSessions(
  admissionClass: string,
  admissionSession: string,
  currentSession: string
): Array<{ sessionYear: string; className: string }> {
  const admissionIndex = resolveClassIndex(admissionClass);
  if (admissionIndex < 0) {
    return [{ sessionYear: admissionSession, className: admissionClass }];
  }

  const admissionYear = parseSessionStartYear(admissionSession);
  const currentYear = parseSessionStartYear(currentSession);
  if (admissionYear === null || currentYear === null) {
    return [{ sessionYear: admissionSession, className: MASTER_CLASS_HIERARCHY[admissionIndex] }];
  }

  const gap = currentYear - admissionYear;
  if (gap <= 0) {
    return [{ sessionYear: admissionSession, className: MASTER_CLASS_HIERARCHY[admissionIndex] }];
  }

  const sessions: Array<{ sessionYear: string; className: string }> = [];
  for (let i = 0; i <= gap; i++) {
    const yearStart = admissionYear + i;
    const sessionString = `${yearStart}-${yearStart + 1}`;
    const index = Math.min(admissionIndex + i, MASTER_CLASS_HIERARCHY.length - 1);
    sessions.push({ sessionYear: sessionString, className: MASTER_CLASS_HIERARCHY[index] });
  }
  return sessions;
}

// ========================================================
// GRADING, TERM NORMALIZATION & REPORT CARD HELPERS
// ========================================================

const PRE_PRIMARY_NURSERY = new Set(["NURSERY - PP3", "NURSERY", "PP3"]);
const PRE_PRIMARY_LKG = new Set(["LKG - PP2", "LKG", "PP2", "L.K.G", "L.K.G."]);
const PRE_PRIMARY_UKG = new Set(["UKG - PP1", "UKG", "PP1", "U.K.G", "U.K.G."]);

const MID_LEVELS = new Set<string>();
const SECONDARY = new Set<string>();

for (let i = 3; i <= 8; i++) {
  const roman = toRoman(i);
  MID_LEVELS.add(`CLASS ${i}`);
  MID_LEVELS.add(`CLASS ${roman}`);
  MID_LEVELS.add(`Class ${i}`);
  MID_LEVELS.add(`CLASS-${i}`);
  MID_LEVELS.add(`CLASS-${roman}`);
  MID_LEVELS.add(`${i}`);
  MID_LEVELS.add(roman);
}

for (let i = 9; i <= 12; i++) {
  const roman = toRoman(i);
  SECONDARY.add(`CLASS ${i}`);
  SECONDARY.add(`CLASS ${roman}`);
  SECONDARY.add(`Class ${i}`);
  SECONDARY.add(`CLASS-${i}`);
  SECONDARY.add(`CLASS-${roman}`);
  SECONDARY.add(`${i}`);
  SECONDARY.add(roman);
}

export interface ReportCardRouteInfo {
  route: string;
  label: string;
  badge: string;
  color: string;
}

/**
 * Standard Letter Grade Converter for Classes up to Class 2 (Nursery to Class 2).
 * Lower Primary legend uses: A+ (Best), A (Very Good), B (Good), C (Special Attention Required).
 * Full 8-band letter grades (A+, A, B+, B, C+, C, D, E) are preserved for Registers.
 */
export function convertScoreOrGradeToLetterGrade(
  value: string | number | null | undefined,
  maxMarks: number = 100
): string {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value).trim();
  if (!str) return "";

  const upper = str.toUpperCase();
  if (upper === "AB" || upper === "ABSENT") return "AB";
  if (upper === "ML" || upper === "LEAVE") return "ML";
  if (["A+", "A", "B+", "B", "C+", "C", "D", "E"].includes(upper)) {
    return upper;
  }
  if (upper === "A1") return "A+";
  if (upper === "A2") return "A";
  if (upper === "B1") return "B+";
  if (upper === "B2") return "B";
  if (upper === "C1") return "C+";
  if (upper === "C2") return "C";
  if (upper === "D1" || upper === "D2") return "D";
  if (upper === "E1" || upper === "E2") return "E";

  const num = typeof value === "number" ? value : parseFloat(str);
  if (!isNaN(num)) {
    const max = maxMarks > 0 ? maxMarks : 100;
    const pct = (num / max) * 100;
    if (pct >= 91) return "A+";
    if (pct >= 81) return "A";
    if (pct >= 71) return "B+";
    if (pct >= 61) return "B";
    if (pct >= 51) return "C+";
    if (pct >= 41) return "C";
    if (pct >= 33) return "D";
    return "E";
  }

  return str;
}

/**
 * Converts any numeric score or letter grade strictly onto the 4-band Lower Primary legend:
 * A+ (Best, >=85%), A (Very Good, >=70%), B (Good, >=50%), C (Special Attention Required, <50%).
 */
export function convertToLowerPrimaryLegendGrade(
  value: string | number | null | undefined,
  maxMarks: number = 100
): string {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value).trim();
  if (!str) return "";
  const upper = str.toUpperCase();
  if (upper === "AB" || upper === "ABSENT") return "AB";
  if (upper === "ML" || upper === "LEAVE") return "ML";
  if (upper === "A+" || upper === "A1" || upper === "****" || upper === "BEST") return "A+";
  if (upper === "A" || upper === "A2" || upper === "B+" || upper === "B1" || upper === "***" || upper === "VERY GOOD") return "A";
  if (upper === "B" || upper === "B2" || upper === "C+" || upper === "C1" || upper === "**" || upper === "GOOD") return "B";
  if (upper === "C" || upper === "C2" || upper === "D" || upper === "D1" || upper === "D2" || upper === "E" || upper === "E1" || upper === "E2" || upper === "*" || upper === "SPECIAL ATTENTION") return "C";

  const num = typeof value === "number" ? value : parseFloat(str);
  if (!isNaN(num)) {
    const max = maxMarks > 0 ? maxMarks : 100;
    const pct = (num / max) * 100;
    if (pct >= 85) return "A+";
    if (pct >= 70) return "A";
    if (pct >= 50) return "B";
    return "C";
  }

  return str;
}

/**
 * Normalizes exam/term names to canonical 4-term keys: "term1" | "term2" | "term3" | "term4".
 * Explicitly distinguishes "Unit Test 2" / "Assessment 2" (-> term3) from "Term 2" / "Half Yearly" (-> term2).
 */
export function normalizeTermKey(examType: string | null | undefined): "term1" | "term2" | "term3" | "term4" | null {
  if (!examType) return null;
  const t = examType.trim().toUpperCase();

  // Term 4 / IV / Annual / Final
  if (
    t === "IV" ||
    t === "TERM 4" ||
    t === "TERM IV" ||
    t === "TERM-4" ||
    t === "TERM-IV" ||
    t === "ANNUAL" ||
    t === "ANNUAL EXAM" ||
    t === "FINAL" ||
    t === "FINAL EXAM" ||
    t === "YEARLY" ||
    t === "T4" ||
    /\b(iv|4|annual|final|yearly)\b/i.test(t)
  ) {
    return "term4";
  }

  // Term 3 / III / Unit Test 2 / UT2 / Assessment 2 (MUST check BEFORE generic "2")
  if (
    t === "III" ||
    t === "TERM 3" ||
    t === "TERM III" ||
    t === "TERM-3" ||
    t === "TERM-III" ||
    t === "UT2" ||
    t === "UT 2" ||
    t === "UT-2" ||
    t === "UNIT TEST 2" ||
    t === "UNIT TEST-2" ||
    t === "UNIT TEST - 2" ||
    t === "ASSESSMENT 2" ||
    t === "ASSESSMENT-2" ||
    t === "ASS 2" ||
    t === "ASS2" ||
    t === "UT3" ||
    t === "T3" ||
    /\b(iii|3|ut\s*-?\s*2|unit\s+test\s*-?\s*2|assessment\s*-?\s*2|ass\s*-?\s*2)\b/i.test(t)
  ) {
    return "term3";
  }

  // Term 2 / II / Half Yearly / Mid Term
  if (
    t === "II" ||
    t === "TERM 2" ||
    t === "TERM II" ||
    t === "TERM-2" ||
    t === "TERM-II" ||
    t === "HALF" ||
    t === "HALF YEARLY" ||
    t === "HALF-YEARLY" ||
    t === "HALFYEARLY" ||
    t === "MID TERM" ||
    t === "MID-TERM" ||
    t === "HY" ||
    t === "T2" ||
    /\b(ii|2|half|hy|mid)\b/i.test(t)
  ) {
    return "term2";
  }

  // Term 1 / I / Unit Test 1 / UT1 / Assessment 1
  if (
    t === "I" ||
    t === "TERM 1" ||
    t === "TERM I" ||
    t === "TERM-1" ||
    t === "TERM-I" ||
    t === "UT1" ||
    t === "UT 1" ||
    t === "UT-1" ||
    t === "UNIT TEST 1" ||
    t === "UNIT TEST-1" ||
    t === "UNIT TEST - 1" ||
    t === "ASSESSMENT 1" ||
    t === "ASSESSMENT-1" ||
    t === "ASS 1" ||
    t === "ASS1" ||
    t === "T1" ||
    /\b(i|1|ut\s*-?\s*1|unit\s+test\s*-?\s*1|assessment\s*-?\s*1|ass\s*-?\s*1)\b/i.test(t)
  ) {
    return "term1";
  }

  return null;
}

/**
 * Formats an integer rank cleanly with ordinal suffix (1 -> "1st ( R )", 11 -> "11th ( R )").
 */
export function formatOrdinalRank(rank: number | string | null | undefined): string {
  if (rank === null || rank === undefined || rank === "") return "";
  if (typeof rank === "string") {
    const trimmed = rank.trim();
    if (!trimmed || trimmed === "—") return "";
    const numOnly = parseInt(trimmed, 10);
    if (!isNaN(numOnly) && String(numOnly) === trimmed) {
      return formatOrdinalRank(numOnly);
    }
    return trimmed;
  }
  const n = Math.floor(rank);
  if (!Number.isFinite(n) || n <= 0) return "";
  const mod100 = n % 100;
  let suffix = "th";
  if (mod100 < 11 || mod100 > 13) {
    if (n % 10 === 1) suffix = "st";
    else if (n % 10 === 2) suffix = "nd";
    else if (n % 10 === 3) suffix = "rd";
  }
  return `${n}${suffix} ( R )`;
}

/**
 * Strips any accidental duplicate "Promoted to " prefix from a class/result string.
 */
export function stripPromotedPrefix(val: string | null | undefined): string {
  if (!val) return "";
  let cleaned = val.trim();
  while (/^promoted\s+to\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^promoted\s+to\s+/i, "").trim();
  }
  return cleaned;
}

/**
 * Resolves the dynamic promotion/result footer label and value for all 4 Report Cards.
 */
export function formatReportCardResultBanner(
  resultStatus?: string | null,
  promotedToClass?: string | null,
  currentClass?: string | null
): { label: string; value: string; tone: "promoted" | "detained" | "passed_out" | "enrolled" } {
  const statusUpper = (resultStatus || "").trim().toUpperCase();
  const cleanTarget = stripPromotedPrefix(promotedToClass);

  if (statusUpper === "DETAINED" || statusUpper.includes("DETAIN") || statusUpper.includes("REPEAT") || statusUpper.includes("FAIL")) {
    const repeatCls = cleanTarget || currentClass || "";
    return {
      label: "Annual Result Status :-",
      value: repeatCls ? `Detained / To Repeat ${repeatCls}` : "Detained / To Repeat Same Class",
      tone: "detained",
    };
  }

  if (statusUpper === "PASSED_OUT" || statusUpper === "PASSED OUT" || statusUpper.includes("GRADUAT")) {
    return {
      label: "Annual Result Status :-",
      value: "Passed Out (Graduated)",
      tone: "passed_out",
    };
  }

  if (statusUpper === "ENROLLED" || (!statusUpper && !cleanTarget)) {
    return {
      label: "Passed & Promoted to Class :-",
      value: "",
      tone: "enrolled",
    };
  }

  if (statusUpper === "PROMOTED" || statusUpper.startsWith("PROMOTED")) {
    const targetFromLegacy = statusUpper.startsWith("PROMOTED TO ")
      ? stripPromotedPrefix(resultStatus)
      : "";
    return {
      label: "Passed & Promoted to Class :-",
      value: cleanTarget || targetFromLegacy || getNextClassInHierarchy(currentClass || "") || "",
      tone: "promoted",
    };
  }

  // Fallback for custom result strings
  return {
    label: "Passed & Promoted to Class :-",
    value: cleanTarget || stripPromotedPrefix(resultStatus) || "",
    tone: "promoted",
  };
}

/**
 * Returns the Roman numeral header for Senior Wing report cards (Class 9..12 -> "CLASS - IX".."CLASS - XII").
 */
export function getSeniorClassHeaderLabel(className: string | null | undefined): string {
  const idx = resolveClassIndex(className || "");
  if (idx >= 11 && idx <= 14) {
    // idx 11 = Class 9 (9 = idx - 2)
    return `CLASS - ${toRoman(idx - 2)}`;
  }
  const clean = (className || "").trim().toUpperCase();
  if (clean) return clean;
  return "CLASS - IX";
}

/**
 * Evaluates a single marks cell using the strict AB / 0 denominator integrity rule:
 * - Blank or ML (Medical Leave) -> excluded from denominator (mid-year reports not penalized)
 * - Explicit numeric (including 0) -> counted in both numerator and denominator
 * - AB (Absent) -> counted as 0 obtained out of maxMarks in denominator (prevents 100% A1 loophole)
 */
export function evaluateMarkForAggregate(
  value: number | string | null | undefined,
  grade: string | null | undefined,
  maxMarks: number
): { counted: boolean; obtained: number; max: number; isAbsent: boolean } {
  const safeMax = Number.isFinite(maxMarks) && maxMarks > 0 ? maxMarks : 100;

  if (typeof value === "number" && !isNaN(value)) {
    return { counted: true, obtained: value, max: safeMax, isAbsent: false };
  }

  const strVal = value !== null && value !== undefined ? String(value).trim().toUpperCase() : "";
  const strGrade = grade ? String(grade).trim().toUpperCase() : "";

  if (strVal === "AB" || strVal === "ABSENT" || (!strVal && (strGrade === "AB" || strGrade === "ABSENT"))) {
    return { counted: true, obtained: 0, max: safeMax, isAbsent: true };
  }

  if (strVal === "ML" || strVal === "LEAVE" || (!strVal && (strGrade === "ML" || strGrade === "LEAVE"))) {
    return { counted: false, obtained: 0, max: 0, isAbsent: false };
  }

  if (strVal !== "") {
    const parsed = parseFloat(strVal);
    if (!isNaN(parsed)) {
      return { counted: true, obtained: parsed, max: safeMax, isAbsent: false };
    }
  }

  return { counted: false, obtained: 0, max: 0, isAbsent: false };
}

/**
 * Strict exact-match report card route resolver.
 * Pre-Primary: Nursery, LKG, UKG -> pre-primary
 * Lower Primary: Class 1, Class 2 -> lower-primary (Grades only on Card)
 * Upper Primary & Junior: Class 3 to Class 8 -> mid-levels (Numeric marks & grand totals)
 * Secondary & Senior Secondary: Class 9 to Class 12 -> class-ix (Numeric marks & grand totals)
 */
export function getReportCardRouteForClass(className: string): ReportCardRouteInfo {
  const norm = (className || "").toUpperCase().trim();

  if (PRE_PRIMARY_NURSERY.has(norm) || PRE_PRIMARY_LKG.has(norm) || PRE_PRIMARY_UKG.has(norm)) {
    return {
      route: "pre-primary",
      label: "Pre-Primary Foundation Card",
      badge: "Early Childhood (4-Term)",
      color: "bg-rose-950/60 text-rose-300 border-rose-800/60 hover:bg-rose-900/60",
    };
  }

  if (MID_LEVELS.has(norm)) {
    return {
      route: "mid-levels",
      label: "Mid-Levels Progress Card (III–VIII)",
      badge: "Upper Primary & Junior Wing",
      color: "bg-amber-950/60 text-amber-300 border-amber-800/60 hover:bg-amber-900/60",
    };
  }

  if (SECONDARY.has(norm)) {
    return {
      route: "class-ix",
      label: "Senior Wing Progress Card (IX–XII)",
      badge: "Secondary Board Standard",
      color: "bg-indigo-950/60 text-indigo-300 border-indigo-800/60 hover:bg-indigo-900/60",
    };
  }

  return {
    route: "lower-primary",
    label: "Lower Primary Holistic Card (I–II)",
    badge: "Primary Wing (Grades)",
    color: "bg-blue-950/60 text-blue-300 border-blue-800/60 hover:bg-blue-900/60",
  };
}

/**
 * Strict report card path resolver (compact version for directory table).
 */
export function getReportCardPathForClass(className: string): {
  path: string;
  label: string;
  color: string;
} {
  const info = getReportCardRouteForClass(className);
  const labelMap: Record<string, string> = {
    "pre-primary": "Pre-Prim",
    "mid-levels": "Mid-Levels",
    "class-ix": "Senior Card",
    "lower-primary": "Primary Card",
  };
  return {
    path: info.route,
    label: labelMap[info.route] || "Card",
    color: info.color,
  };
}

export function isPrePrimaryClass(className: string): boolean {
  const norm = (className || "").toUpperCase().trim();
  return PRE_PRIMARY_NURSERY.has(norm) || PRE_PRIMARY_LKG.has(norm) || PRE_PRIMARY_UKG.has(norm);
}
