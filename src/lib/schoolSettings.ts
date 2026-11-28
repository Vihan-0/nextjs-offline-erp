import prisma from "@/lib/prisma";
import { normalizeSessionYear, CURRENT_SESSION } from "@/lib/classHierarchy";

export interface ActiveSchoolSettings {
  activeSessionYear: string;
  feeDueDayOfMonth: number;
  feeDueFollowingMonth: boolean;
  defaultLateFinePerDay: number;
}

/**
 * Server-side single source of truth for SchoolSettings.
 * Reads singleton row (id = 1) from SQLite with safe fallback to CURRENT_SESSION.
 */
export async function getSchoolSettings(): Promise<ActiveSchoolSettings> {
  try {
    const row = await prisma.schoolSettings.findUnique({ where: { id: 1 } });
    if (row) {
      return {
        activeSessionYear: normalizeSessionYear(row.activeSessionYear),
        feeDueDayOfMonth: row.feeDueDayOfMonth,
        feeDueFollowingMonth: row.feeDueFollowingMonth,
        defaultLateFinePerDay: row.defaultLateFinePerDay,
      };
    }
  } catch (err) {
    console.warn("[schoolSettings] Falling back to default settings:", err);
  }
  return {
    activeSessionYear: CURRENT_SESSION,
    feeDueDayOfMonth: 10,
    feeDueFollowingMonth: false,
    defaultLateFinePerDay: 0,
  };
}

/**
 * Returns the school's currently active academic session year from SchoolSettings.
 */
export async function getActiveSessionYear(): Promise<string> {
  const settings = await getSchoolSettings();
  return settings.activeSessionYear;
}
