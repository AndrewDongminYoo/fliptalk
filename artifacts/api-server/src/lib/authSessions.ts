import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db, authSessionsTable, usersTable, type User } from '@workspace/db';

export const AUTH_COOKIE = '__Host-ft_auth';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function secret(): string {
  const s = process.env['SESSION_SECRET'];
  if (!s) throw new Error('SESSION_SECRET is required');
  return s;
}

/** CSRF token bound to one session; useless without that session's cookie. */
export function csrfTokenFor(tokenHash: string): string {
  return createHmac('sha256', secret())
    .update(`csrf:${tokenHash}`)
    .digest('base64url');
}

export type ResolvedSession = {
  sessionId: number;
  tokenHash: string;
  user: User;
};

/** Looks up a live (unexpired, unrevoked) session by its raw cookie token. */
export async function findSession(
  token: string,
): Promise<ResolvedSession | null> {
  const tokenHash = sha256(token);
  const [row] = await db
    .select({ session: authSessionsTable, user: usersTable })
    .from(authSessionsTable)
    .innerJoin(usersTable, eq(authSessionsTable.userId, usersTable.id))
    .where(
      and(
        eq(authSessionsTable.tokenHash, tokenHash),
        isNull(authSessionsTable.revokedAt),
        gt(authSessionsTable.expiresAt, new Date()),
      ),
    );
  if (!row) return null;
  return { sessionId: row.session.id, tokenHash, user: row.user };
}

export async function createSession(
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db
    .insert(authSessionsTable)
    .values({ tokenHash: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await db
    .update(authSessionsTable)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(authSessionsTable.tokenHash, sha256(token)),
        isNull(authSessionsTable.revokedAt),
      ),
    );
}

/** Revokes every live session of a user (sign out on all devices). */
export async function revokeAllSessionsForUser(
  userId: number,
): Promise<number> {
  const rows = await db
    .update(authSessionsTable)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(authSessionsTable.userId, userId),
        isNull(authSessionsTable.revokedAt),
      ),
    )
    .returning({ id: authSessionsTable.id });
  return rows.length;
}
