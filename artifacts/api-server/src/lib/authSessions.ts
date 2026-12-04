import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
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
  await touchSession(row.session.id, row.session.lastSeenAt);
  return { sessionId: row.session.id, tokenHash, user: row.user };
}

/** How often (at most) a session's last-seen time is written. */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

/** Throttled last-seen update so ordinary requests rarely write. */
async function touchSession(
  id: number,
  lastSeenAt: Date | null,
): Promise<void> {
  const now = Date.now();
  if (lastSeenAt && now - lastSeenAt.getTime() < LAST_SEEN_INTERVAL_MS) return;
  const threshold = new Date(now - LAST_SEEN_INTERVAL_MS);
  await db
    .update(authSessionsTable)
    .set({ lastSeenAt: new Date(now) })
    .where(
      and(
        eq(authSessionsTable.id, id),
        or(
          isNull(authSessionsTable.lastSeenAt),
          lt(authSessionsTable.lastSeenAt, threshold),
        ),
      ),
    );
}

const MAX_USER_AGENT = 512;
/** Bound declared as `maxItems` on AuthSessionList.sessions in the OpenAPI spec. */
export const MAX_ACTIVE_SESSIONS = 50;

export async function createSession(
  userId: number,
  userAgent?: string | null,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(authSessionsTable).values({
    tokenHash: sha256(token),
    userId,
    expiresAt,
    userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT) : null,
    lastSeenAt: new Date(),
  });
  await revokeSessionsBeyondLimit(userId);
  return { token, expiresAt };
}

/**
 * Keeps at most MAX_ACTIVE_SESSIONS live sessions per user by revoking the
 * least recently used ones, so the device list stays within its declared bound.
 */
async function revokeSessionsBeyondLimit(userId: number): Promise<void> {
  const stale = await db
    .select({ id: authSessionsTable.id })
    .from(authSessionsTable)
    .where(liveFor(userId))
    .orderBy(...recentFirst)
    .offset(MAX_ACTIVE_SESSIONS);
  if (stale.length === 0) return;
  await db
    .update(authSessionsTable)
    .set({ revokedAt: new Date() })
    .where(
      inArray(
        authSessionsTable.id,
        stale.map((r) => r.id),
      ),
    );
}

const liveFor = (userId: number) =>
  and(
    eq(authSessionsTable.userId, userId),
    isNull(authSessionsTable.revokedAt),
    gt(authSessionsTable.expiresAt, new Date()),
  );

const recentFirst = [
  desc(
    sql`coalesce(${authSessionsTable.lastSeenAt}, ${authSessionsTable.createdAt})`,
  ),
  desc(authSessionsTable.id),
];

/** Live (unexpired, unrevoked) sessions of a user, most recently used first. */
export async function listActiveSessionsForUser(userId: number) {
  return db
    .select({
      id: authSessionsTable.id,
      createdAt: authSessionsTable.createdAt,
      lastSeenAt: authSessionsTable.lastSeenAt,
      userAgent: authSessionsTable.userAgent,
    })
    .from(authSessionsTable)
    .where(liveFor(userId))
    .orderBy(...recentFirst)
    .limit(MAX_ACTIVE_SESSIONS);
}

/** Revokes one live session, only if it belongs to `userId`. */
export async function revokeSessionForUser(
  userId: number,
  sessionId: number,
): Promise<boolean> {
  const rows = await db
    .update(authSessionsTable)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(authSessionsTable.id, sessionId),
        eq(authSessionsTable.userId, userId),
        isNull(authSessionsTable.revokedAt),
        gt(authSessionsTable.expiresAt, new Date()),
      ),
    )
    .returning({ id: authSessionsTable.id });
  return rows.length > 0;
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
