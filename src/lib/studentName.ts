/**
 * Centralized student name formatting utilities.
 * Safely joins optional middle names without duplicate whitespace.
 */

export function formatStudentFullName(
  firstName?: string | null,
  middleName?: string | null,
  lastName?: string | null
): string {
  return [firstName, middleName, lastName]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

export function getStudentInitials(
  firstName?: string | null,
  middleName?: string | null,
  lastName?: string | null
): string {
  const f = (firstName ?? "").trim();
  const m = (middleName ?? "").trim();
  const l = (lastName ?? "").trim();

  if (f && l) return `${f.charAt(0)}${l.charAt(0)}`.toUpperCase();
  if (f && m) return `${f.charAt(0)}${m.charAt(0)}`.toUpperCase();
  if (f) return f.slice(0, 2).toUpperCase();
  return "S";
}
