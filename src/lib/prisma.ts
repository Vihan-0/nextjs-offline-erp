import { PrismaClient } from '@/generated/prisma';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasPromise?: Promise<void>;
};

const url = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url, timeout: 5000 });

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Safely enables SQLite WAL journal mode and 5-second busy_timeout once per process
 * so concurrent reads/writes and offline multi-tab school usage never fail with SQLITE_BUSY.
 */
export function ensureSqlitePragmas(): Promise<void> {
  if (!globalForPrisma.prismaPragmasPromise) {
    globalForPrisma.prismaPragmasPromise = (async () => {
      try {
        await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
        await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
      } catch (err) {
        console.warn(
          'SQLite PRAGMA initialization warning:',
          err instanceof Error ? err.message : err
        );
      }
    })();
  }
  return globalForPrisma.prismaPragmasPromise;
}

void ensureSqlitePragmas();

export default prisma;

