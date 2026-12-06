import { isNotNull, lte, or } from 'drizzle-orm';
import {
  db,
  authConsumedAppleTokensTable,
  authLoginAttemptsTable,
  authMobileExchangeCodesTable,
  authSessionsTable,
} from '@workspace/db';
import { logger } from './logger';

const AUTH_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes sign-in records that can never be used again: sessions that have
 * expired or been revoked, and login attempts past their expiry (consumed
 * attempts are already deleted by the callback).
 */
export async function pruneStaleAuthRecords(
  now: Date = new Date(),
): Promise<{ sessions: number; loginAttempts: number }> {
  const sessions = await db
    .delete(authSessionsTable)
    .where(
      or(
        lte(authSessionsTable.expiresAt, now),
        isNotNull(authSessionsTable.revokedAt),
      ),
    )
    .returning({ id: authSessionsTable.id });
  const attempts = await pruneExpiredLoginAttempts(now);
  return { sessions: sessions.length, loginAttempts: attempts };
}

export async function pruneExpiredLoginAttempts(
  now: Date = new Date(),
): Promise<number> {
  const rows = await db
    .delete(authLoginAttemptsTable)
    .where(lte(authLoginAttemptsTable.expiresAt, now))
    .returning({ stateHash: authLoginAttemptsTable.stateHash });
  await db
    .delete(authMobileExchangeCodesTable)
    .where(lte(authMobileExchangeCodesTable.expiresAt, now));
  await db
    .delete(authConsumedAppleTokensTable)
    .where(lte(authConsumedAppleTokensTable.expiresAt, now));
  return rows.length;
}

/** Runs the cleanup now and then on an interval; never keeps the process alive. */
export function startAuthCleanup(
  intervalMs = AUTH_CLEANUP_INTERVAL_MS,
): () => void {
  const run = async () => {
    try {
      const removed = await pruneStaleAuthRecords();
      if (removed.sessions || removed.loginAttempts)
        logger.info(removed, 'Pruned stale sign-in records');
    } catch (err) {
      logger.warn(
        { err: { name: (err as Error).name, message: (err as Error).message } },
        'Sign-in record cleanup failed',
      );
    }
  };
  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
