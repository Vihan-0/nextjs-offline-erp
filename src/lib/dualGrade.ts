import { convertToLowerPrimaryLegendGrade } from "./classHierarchy";

/**
 * Shared Dual-Component Grading Helper (`Part 1 / Part 2`)
 * Used across Pre-Primary and Lower Primary Report Cards, Drawers, and Marks Register sync.
 */

export interface DualComponentLabels {
  left: string;
  right: string;
}

/**
 * Explicit registry of Pre-Primary sub-metrics that represent TWO distinct skills
 * graded independently on a single row.
 */
export const PRE_PRIMARY_DUAL_ITEMS: Record<string, DualComponentLabels> = {
  "Reading / Recitation": { left: "Reading", right: "Recitation" },
  "Writing / Dictation": { left: "Writing", right: "Dictation" },
  "Written / Activity": { left: "Written", right: "Activity" },
  "Dance/Music": { left: "Dance", right: "Music" },
  "Willingness to Learn/Regularity": { left: "Willingness to Learn", right: "Regularity" },
  "Independence / Responsibility": { left: "Independence", right: "Responsibility" },
};

/**
 * Explicit registry of Lower Primary academic components and developmental items
 * that represent TWO distinct skills graded independently on a single row.
 *
 * Intentionally excludes single-activity labels like "PT/Game" and combined labels
 * like "Sketching/coloring origami".
 */
export const LOWER_PRIMARY_DUAL_COMPONENTS: Record<string, DualComponentLabels> = {
  "Literature/Language": { left: "Literature", right: "Language" },
  "Writing / Dictation": { left: "Writing", right: "Dictation" },
  "Reading / Recitation": { left: "Reading", right: "Recitation" },
  "Project / Oral": { left: "Project", right: "Oral" },
  "Theory/Practical": { left: "Theory", right: "Practical" },
  "Dance/Music": { left: "Dance", right: "Music" },
};

export function getPrePrimaryDualLabels(item: string): DualComponentLabels | null {
  return PRE_PRIMARY_DUAL_ITEMS[item] ?? null;
}

export function getLowerPrimaryDualLabels(componentOrItem: string): DualComponentLabels | null {
  return LOWER_PRIMARY_DUAL_COMPONENTS[componentOrItem] ?? null;
}

function cleanHalfToken(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-" || trimmed === "–") {
    return "";
  }
  return trimmed;
}

/**
 * Parses a saved dual-component grade string into `[left, right]`.
 * - `"A / B"` -> `["A", "B"]`
 * - `"A / —"` -> `["A", ""]`
 * - `"— / B"` -> `["", "B"]`
 * - Legacy single value `"C"` (without `/`) -> `["C", ""]` (backward-compatible, never crashes)
 * - Empty/null -> `["", ""]`
 */
export function parseDualValue(val?: string | null): [string, string] {
  if (!val || typeof val !== "string") return ["", ""];
  const trimmed = val.trim();
  if (!trimmed) return ["", ""];

  if (!trimmed.includes("/")) {
    return [cleanHalfToken(trimmed), ""];
  }

  const slashIdx = trimmed.indexOf("/");
  const left = cleanHalfToken(trimmed.slice(0, slashIdx));
  const right = cleanHalfToken(trimmed.slice(slashIdx + 1));
  return [left, right];
}

/**
 * Formats two independent component grades into a canonical slash-separated string:
 * - Both blank -> `""`
 * - Both filled -> `"A / B"`
 * - Only left filled -> `"A / —"`
 * - Only right filled -> `"— / B"`
 */
export function formatDualValue(left?: string | null, right?: string | null): string {
  const l = cleanHalfToken(left);
  const r = cleanHalfToken(right);
  if (!l && !r) return "";
  if (l && r) return `${l} / ${r}`;
  if (l) return `${l} / —`;
  return `— / ${r}`;
}

/**
 * Converts a single or slash-separated dual Lower Primary grade into strict 4-band
 * legend grades (`A+`, `A`, `B`, `C`, `AB`, `ML`) while preserving `"Left / Right"` format.
 */
export function formatLowerPrimaryGradeValue(val?: string | number | null): string {
  if (val === null || val === undefined || val === "") return "";
  const raw = String(val).trim();
  if (!raw) return "";

  if (raw.includes("/")) {
    const [leftRaw, rightRaw] = parseDualValue(raw);
    const leftGrade = leftRaw ? convertToLowerPrimaryLegendGrade(leftRaw) : "";
    const rightGrade = rightRaw ? convertToLowerPrimaryLegendGrade(rightRaw) : "";
    return formatDualValue(leftGrade, rightGrade);
  }

  return convertToLowerPrimaryLegendGrade(raw);
}
