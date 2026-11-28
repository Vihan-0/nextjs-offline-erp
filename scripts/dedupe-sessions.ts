import "dotenv/config";
import Database from "better-sqlite3";
import path from "path";

/**
 * Idempotent Live Production SQLite Deduplication & Normalization Script
 *
 * Run BEFORE `npx prisma db push` (and safe to re-run anytime):
 *   npx tsx scripts/dedupe-sessions.ts
 *
 * What it safely does inside a single atomic SQLite transaction:
 * 1. Normalizes `AcademicSession.sessionYear` (e.g. "2026-27" -> "2026-2027").
 * 2. Merges duplicate `(studentSrNumber, normalizedSessionYear)` rows in `AcademicSession`
 *    while preserving ALL marks (`Mark`) and soft skills (`SoftSkill`) and keeping the
 *    richest non-null metadata on the canonical row.
 * 3. Normalizes `StudentFeeProfile.sessionYear` and merges any duplicate
 *    `(studentSrNumber, normalizedSessionYear)` rows, preserving all `FeePayment` rows.
 * 4. Standardizes `Parent.relationType` case drift ("FATHER" -> "Father", "MOTHER" -> "Mother",
 *    "GUARDIAN" -> "Guardian").
 */

interface AcademicSessionRow {
  id: string;
  studentSrNumber: string;
  sessionYear: string;
  className: string;
  section: string | null;
  rollNumber: string | null;
  halfYearlyAttendance: number | null;
  halfYearlyTotalDays: number | null;
  annualAttendance: number | null;
  annualTotalDays: number | null;
  totalMeetingsPresent: number | null;
  totalMeetings: number | null;
  resultStatus: string | null;
  rank: number | null;
  createdAt: string;
  updatedAt: string;
}

interface MarkRow {
  id: string;
  academicSessionId: string;
  subjectName: string;
  examType: string;
  oralMarksObtained: number | null;
  oralMaxMarks: number | null;
  writtenMarksObtained: number | null;
  writtenMaxMarks: number | null;
  totalMarksObtained: number | null;
  totalMaxMarks: number | null;
  grade: string | null;
  updatedAt: string;
}

interface SoftSkillRow {
  id: string;
  academicSessionId: string;
  skillName: string;
  term: string;
  grade: string;
  remarks: string | null;
  updatedAt: string;
}

interface FeeProfileRow {
  id: string;
  studentSrNumber: string;
  sessionYear: string;
  createdAt: string;
  updatedAt: string;
}

function normalizeSessionYearLocal(session: string | null | undefined): string {
  if (!session || typeof session !== "string") return "2026-2027";
  const clean = session.trim();
  const rangeMatch = clean.match(/^(\d{4})\s*[-–/]\s*\d{2,4}$/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    return `${start}-${start + 1}`;
  }
  const singleMatch = clean.match(/^(\d{4})$/);
  if (singleMatch) {
    const start = parseInt(singleMatch[1], 10);
    return `${start}-${start + 1}`;
  }
  return clean || "2026-2027";
}

function resolveDatabasePath(): string {
  const rawUrl = process.env.DATABASE_URL || "file:./dev.db";
  const stripped = rawUrl.replace(/^file:/, "");
  return path.isAbsolute(stripped) ? stripped : path.resolve(process.cwd(), stripped);
}

function markRichnessScore(m: MarkRow): number {
  let score = 0;
  if (m.totalMarksObtained !== null) score += 4;
  if (m.writtenMarksObtained !== null) score += 2;
  if (m.oralMarksObtained !== null) score += 2;
  if (m.grade && m.grade.trim() !== "") score += 3;
  if (m.totalMaxMarks !== null) score += 1;
  return score;
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

function run(): void {
  const dbPath = resolveDatabasePath();
  console.log(`[dedupe-sessions] Opening SQLite database: ${dbPath}`);

  const db = new Database(dbPath, { timeout: 5000 });
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");

  try {
    let sessionsScanned = 0;
    let sessionYearsNormalized = 0;
    let duplicateSessionsMerged = 0;
    let marksReparented = 0;
    let marksMergedAndDeduped = 0;
    let softSkillsReparented = 0;
    let softSkillsMergedAndDeduped = 0;
    let feeProfilesNormalized = 0;
    let duplicateFeeProfilesMerged = 0;
    let feePaymentsReparented = 0;
    let parentRelationsNormalized = 0;

    const runTransaction = db.transaction(() => {
      // ── 1. Dedupe & Normalize AcademicSession ──────────────────────────────
      if (tableExists(db, "AcademicSession")) {
        const sessions = db
          .prepare("SELECT * FROM AcademicSession ORDER BY updatedAt DESC, createdAt DESC")
          .all() as AcademicSessionRow[];
        sessionsScanned = sessions.length;

        const hasMarkTable = tableExists(db, "Mark");
        const hasSoftSkillTable = tableExists(db, "SoftSkill");

        const countMarksStmt = hasMarkTable
          ? db.prepare("SELECT COUNT(*) as cnt FROM Mark WHERE academicSessionId = ?")
          : null;
        const countSkillsStmt = hasSoftSkillTable
          ? db.prepare("SELECT COUNT(*) as cnt FROM SoftSkill WHERE academicSessionId = ?")
          : null;

        // Group by (studentSrNumber, normalizedSessionYear)
        const groups = new Map<string, { normalizedYear: string; rows: AcademicSessionRow[] }>();
        for (const row of sessions) {
          const normalizedYear = normalizeSessionYearLocal(row.sessionYear);
          const key = `${row.studentSrNumber}::${normalizedYear}`;
          const existing = groups.get(key);
          if (existing) {
            existing.rows.push(row);
          } else {
            groups.set(key, { normalizedYear, rows: [row] });
          }
        }

        const updateSessionStmt = db.prepare(`
          UPDATE AcademicSession
          SET
            sessionYear = ?,
            section = ?,
            rollNumber = ?,
            halfYearlyAttendance = ?,
            halfYearlyTotalDays = ?,
            annualAttendance = ?,
            annualTotalDays = ?,
            totalMeetingsPresent = ?,
            totalMeetings = ?,
            resultStatus = ?,
            rank = ?
          WHERE id = ?
        `);
        const deleteSessionStmt = db.prepare("DELETE FROM AcademicSession WHERE id = ?");

        const selectMarksStmt = hasMarkTable
          ? db.prepare("SELECT * FROM Mark WHERE academicSessionId = ?")
          : null;
        const reparentMarkStmt = hasMarkTable
          ? db.prepare("UPDATE Mark SET academicSessionId = ? WHERE id = ?")
          : null;
        const updateMarkStmt = hasMarkTable
          ? db.prepare(`
              UPDATE Mark
              SET
                oralMarksObtained = ?,
                oralMaxMarks = ?,
                writtenMarksObtained = ?,
                writtenMaxMarks = ?,
                totalMarksObtained = ?,
                totalMaxMarks = ?,
                grade = ?
              WHERE id = ?
            `)
          : null;
        const deleteMarkStmt = hasMarkTable
          ? db.prepare("DELETE FROM Mark WHERE id = ?")
          : null;

        const selectSkillsStmt = hasSoftSkillTable
          ? db.prepare("SELECT * FROM SoftSkill WHERE academicSessionId = ?")
          : null;
        const reparentSkillStmt = hasSoftSkillTable
          ? db.prepare("UPDATE SoftSkill SET academicSessionId = ? WHERE id = ?")
          : null;
        const updateSkillStmt = hasSoftSkillTable
          ? db.prepare("UPDATE SoftSkill SET grade = ?, remarks = ? WHERE id = ?")
          : null;
        const deleteSkillStmt = hasSoftSkillTable
          ? db.prepare("DELETE FROM SoftSkill WHERE id = ?")
          : null;

        for (const { normalizedYear, rows } of groups.values()) {
          if (rows.length === 1) {
            const only = rows[0];
            if (only.sessionYear !== normalizedYear) {
              db.prepare("UPDATE AcademicSession SET sessionYear = ? WHERE id = ?").run(
                normalizedYear,
                only.id
              );
              sessionYearsNormalized += 1;
            }
            continue;
          }

          // Pick canonical primary session: most marks+skills -> richest metadata -> newest updatedAt
          const scored = rows.map((r) => {
            const markCnt = countMarksStmt
              ? Number((countMarksStmt.get(r.id) as { cnt: number }).cnt)
              : 0;
            const skillCnt = countSkillsStmt
              ? Number((countSkillsStmt.get(r.id) as { cnt: number }).cnt)
              : 0;
            const metaScore =
              (r.resultStatus ? 2 : 0) +
              (r.annualAttendance !== null || r.totalMeetingsPresent !== null ? 2 : 0) +
              (r.rollNumber ? 1 : 0) +
              (r.section ? 1 : 0);
            return {
              row: r,
              dataCount: markCnt + skillCnt,
              metaScore,
              updatedMs: Date.parse(r.updatedAt) || 0,
            };
          });

          scored.sort((a, b) => {
            if (b.dataCount !== a.dataCount) return b.dataCount - a.dataCount;
            if (b.metaScore !== a.metaScore) return b.metaScore - a.metaScore;
            return b.updatedMs - a.updatedMs;
          });

          const primary = scored[0].row;
          const duplicates = scored.slice(1).map((s) => s.row);

          // Merge non-null metadata from duplicates into primary
          let section = primary.section;
          let rollNumber = primary.rollNumber;
          let halfYearlyAttendance = primary.halfYearlyAttendance;
          let halfYearlyTotalDays = primary.halfYearlyTotalDays;
          let annualAttendance = primary.annualAttendance;
          let annualTotalDays = primary.annualTotalDays;
          let totalMeetingsPresent = primary.totalMeetingsPresent;
          let totalMeetings = primary.totalMeetings;
          let resultStatus = primary.resultStatus;
          let rank = primary.rank;

          // Build lookup maps of existing marks and soft skills on primary session
          const primaryMarksByKey = new Map<string, MarkRow>();
          if (selectMarksStmt) {
            for (const m of selectMarksStmt.all(primary.id) as MarkRow[]) {
              const key = `${m.subjectName.trim().toLowerCase()}::${m.examType.trim().toLowerCase()}`;
              primaryMarksByKey.set(key, m);
            }
          }

          const primarySkillsByKey = new Map<string, SoftSkillRow>();
          if (selectSkillsStmt) {
            for (const sk of selectSkillsStmt.all(primary.id) as SoftSkillRow[]) {
              const key = `${sk.skillName.trim().toLowerCase()}::${sk.term.trim().toLowerCase()}`;
              primarySkillsByKey.set(key, sk);
            }
          }

          for (const dup of duplicates) {
            section = section ?? dup.section;
            rollNumber = rollNumber ?? dup.rollNumber;
            halfYearlyAttendance = halfYearlyAttendance ?? dup.halfYearlyAttendance;
            halfYearlyTotalDays = halfYearlyTotalDays ?? dup.halfYearlyTotalDays;
            annualAttendance = annualAttendance ?? dup.annualAttendance;
            annualTotalDays = annualTotalDays ?? dup.annualTotalDays;
            totalMeetingsPresent = totalMeetingsPresent ?? dup.totalMeetingsPresent;
            totalMeetings = totalMeetings ?? dup.totalMeetings;
            resultStatus = resultStatus ?? dup.resultStatus;
            rank = rank ?? dup.rank;

            // Preserve / merge marks from duplicate
            if (selectMarksStmt && reparentMarkStmt && updateMarkStmt && deleteMarkStmt) {
              const dupMarks = selectMarksStmt.all(dup.id) as MarkRow[];
              for (const dm of dupMarks) {
                const key = `${dm.subjectName.trim().toLowerCase()}::${dm.examType.trim().toLowerCase()}`;
                const existingMark = primaryMarksByKey.get(key);
                if (!existingMark) {
                  reparentMarkStmt.run(primary.id, dm.id);
                  primaryMarksByKey.set(key, { ...dm, academicSessionId: primary.id });
                  marksReparented += 1;
                } else {
                  // Merge non-null fields preferring richer / newer data
                  const dupIsRicher =
                    markRichnessScore(dm) > markRichnessScore(existingMark) ||
                    (markRichnessScore(dm) === markRichnessScore(existingMark) &&
                      (Date.parse(dm.updatedAt) || 0) > (Date.parse(existingMark.updatedAt) || 0));

                  const merged: MarkRow = dupIsRicher
                    ? {
                        ...existingMark,
                        oralMarksObtained: dm.oralMarksObtained ?? existingMark.oralMarksObtained,
                        oralMaxMarks: dm.oralMaxMarks ?? existingMark.oralMaxMarks,
                        writtenMarksObtained: dm.writtenMarksObtained ?? existingMark.writtenMarksObtained,
                        writtenMaxMarks: dm.writtenMaxMarks ?? existingMark.writtenMaxMarks,
                        totalMarksObtained: dm.totalMarksObtained ?? existingMark.totalMarksObtained,
                        totalMaxMarks: dm.totalMaxMarks ?? existingMark.totalMaxMarks,
                        grade: (dm.grade && dm.grade.trim()) ? dm.grade : existingMark.grade,
                        updatedAt: dm.updatedAt,
                      }
                    : {
                        ...existingMark,
                        oralMarksObtained: existingMark.oralMarksObtained ?? dm.oralMarksObtained,
                        oralMaxMarks: existingMark.oralMaxMarks ?? dm.oralMaxMarks,
                        writtenMarksObtained: existingMark.writtenMarksObtained ?? dm.writtenMarksObtained,
                        writtenMaxMarks: existingMark.writtenMaxMarks ?? dm.writtenMaxMarks,
                        totalMarksObtained: existingMark.totalMarksObtained ?? dm.totalMarksObtained,
                        totalMaxMarks: existingMark.totalMaxMarks ?? dm.totalMaxMarks,
                        grade:
                          existingMark.grade && existingMark.grade.trim()
                            ? existingMark.grade
                            : dm.grade,
                      };

                  updateMarkStmt.run(
                    merged.oralMarksObtained,
                    merged.oralMaxMarks,
                    merged.writtenMarksObtained,
                    merged.writtenMaxMarks,
                    merged.totalMarksObtained,
                    merged.totalMaxMarks,
                    merged.grade,
                    existingMark.id
                  );
                  primaryMarksByKey.set(key, merged);
                  deleteMarkStmt.run(dm.id);
                  marksMergedAndDeduped += 1;
                }
              }
            }

            // Preserve / merge soft skills from duplicate
            if (selectSkillsStmt && reparentSkillStmt && updateSkillStmt && deleteSkillStmt) {
              const dupSkills = selectSkillsStmt.all(dup.id) as SoftSkillRow[];
              for (const dsk of dupSkills) {
                const key = `${dsk.skillName.trim().toLowerCase()}::${dsk.term.trim().toLowerCase()}`;
                const existingSkill = primarySkillsByKey.get(key);
                if (!existingSkill) {
                  reparentSkillStmt.run(primary.id, dsk.id);
                  primarySkillsByKey.set(key, { ...dsk, academicSessionId: primary.id });
                  softSkillsReparented += 1;
                } else {
                  const dupNewer =
                    (Date.parse(dsk.updatedAt) || 0) > (Date.parse(existingSkill.updatedAt) || 0);
                  const bestGrade =
                    dupNewer && dsk.grade && dsk.grade.trim()
                      ? dsk.grade
                      : existingSkill.grade || dsk.grade;
                  const bestRemarks = existingSkill.remarks ?? dsk.remarks;

                  updateSkillStmt.run(bestGrade, bestRemarks, existingSkill.id);
                  primarySkillsByKey.set(key, {
                    ...existingSkill,
                    grade: bestGrade,
                    remarks: bestRemarks,
                  });
                  deleteSkillStmt.run(dsk.id);
                  softSkillsMergedAndDeduped += 1;
                }
              }
            }

            // Delete now-empty duplicate AcademicSession
            deleteSessionStmt.run(dup.id);
            duplicateSessionsMerged += 1;
          }

          if (primary.sessionYear !== normalizedYear) {
            sessionYearsNormalized += 1;
          }

          updateSessionStmt.run(
            normalizedYear,
            section,
            rollNumber,
            halfYearlyAttendance,
            halfYearlyTotalDays,
            annualAttendance,
            annualTotalDays,
            totalMeetingsPresent,
            totalMeetings,
            resultStatus,
            rank,
            primary.id
          );
        }
      }

      // ── 2. Dedupe & Normalize StudentFeeProfile ────────────────────────────
      if (tableExists(db, "StudentFeeProfile")) {
        const feeProfiles = db
          .prepare("SELECT id, studentSrNumber, sessionYear, createdAt, updatedAt FROM StudentFeeProfile ORDER BY updatedAt DESC, createdAt DESC")
          .all() as FeeProfileRow[];

        const hasFeePayment = tableExists(db, "FeePayment");
        const groups = new Map<string, { normalizedYear: string; rows: FeeProfileRow[] }>();

        for (const fp of feeProfiles) {
          const normalizedYear = normalizeSessionYearLocal(fp.sessionYear);
          const key = `${fp.studentSrNumber}::${normalizedYear}`;
          const existing = groups.get(key);
          if (existing) {
            existing.rows.push(fp);
          } else {
            groups.set(key, { normalizedYear, rows: [fp] });
          }
        }

        for (const { normalizedYear, rows } of groups.values()) {
          const primary = rows[0];
          if (rows.length > 1) {
            for (const dup of rows.slice(1)) {
              if (hasFeePayment) {
                const res = db
                  .prepare("UPDATE FeePayment SET feeProfileId = ? WHERE feeProfileId = ?")
                  .run(primary.id, dup.id);
                feePaymentsReparented += Number(res.changes);
              }
              db.prepare("DELETE FROM StudentFeeProfile WHERE id = ?").run(dup.id);
              duplicateFeeProfilesMerged += 1;
            }
          }
          if (primary.sessionYear !== normalizedYear) {
            db.prepare("UPDATE StudentFeeProfile SET sessionYear = ? WHERE id = ?").run(
              normalizedYear,
              primary.id
            );
            feeProfilesNormalized += 1;
          }
        }
      }

      // ── 3. Normalize Parent.relationType Case Drift ────────────────────────
      if (tableExists(db, "Parent")) {
        const r1 = db
          .prepare("UPDATE Parent SET relationType = 'Father' WHERE LOWER(TRIM(relationType)) = 'father' AND relationType != 'Father'")
          .run();
        const r2 = db
          .prepare("UPDATE Parent SET relationType = 'Mother' WHERE LOWER(TRIM(relationType)) = 'mother' AND relationType != 'Mother'")
          .run();
        const r3 = db
          .prepare("UPDATE Parent SET relationType = 'Guardian' WHERE LOWER(TRIM(relationType)) = 'guardian' AND relationType != 'Guardian'")
          .run();
        parentRelationsNormalized = Number(r1.changes) + Number(r2.changes) + Number(r3.changes);
      }
    });

    runTransaction();

    console.log("==========================================================");
    console.log("[dedupe-sessions] COMPLETED SUCCESSFULLY (IDEMPOTENT)");
    console.log(`  AcademicSessions scanned:         ${sessionsScanned}`);
    console.log(`  Session years normalized:         ${sessionYearsNormalized}`);
    console.log(`  Duplicate sessions merged:        ${duplicateSessionsMerged}`);
    console.log(`  Marks re-parented (preserved):    ${marksReparented}`);
    console.log(`  Duplicate marks merged cleanly:   ${marksMergedAndDeduped}`);
    console.log(`  SoftSkills re-parented:           ${softSkillsReparented}`);
    console.log(`  Duplicate soft skills merged:     ${softSkillsMergedAndDeduped}`);
    console.log(`  FeeProfiles normalized / merged:  ${feeProfilesNormalized} / ${duplicateFeeProfilesMerged}`);
    console.log(`  FeePayments re-parented:          ${feePaymentsReparented}`);
    console.log(`  Parent relationType normalized:   ${parentRelationsNormalized}`);
    console.log("==========================================================");
  } finally {
    db.close();
  }
}

run();
