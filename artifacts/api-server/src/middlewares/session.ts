import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { User } from '@workspace/db';
import { AUTH_COOKIE, findSession } from '../lib/authSessions';

/**
 * Identity resolution.
 *
 * 1. Account session: an opaque random token in the `__Host-ft_auth` cookie,
 *    looked up by hash in `auth_sessions`. When valid, the request acts as the
 *    Google account and guest data is not reachable through normal routes.
 * 2. Anonymous guest: each browser receives an opaque random owner id in a
 *    signed, httpOnly cookie (`ft_sid`). Guests can translate and keep their
 *    own browser-local history without signing in.
 *
 * The guest cookie is only issued when a guest conversation is created (see
 * persistOwnerCookie). A cookie-less request otherwise gets a throwaway id that
 * owns nothing, so concurrent first-visit requests can never overwrite each
 * other's cookie and orphan a freshly created conversation.
 */

const SESSION_COOKIE = 'ft_sid';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Owner =
  { kind: 'user'; userId: number } | { kind: 'guest'; ownerId: string };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Guest (device) owner id; always set, even for signed-in requests. */
      ownerId?: string;
      ownerIsNew?: boolean;
      user?: User;
      authTokenHash?: string;
      /** Row id of the current account session, when signed in. */
      authSessionId?: number;
      /** An account cookie was sent but it is expired, revoked or unknown. */
      authExpired?: boolean;
    }
  }
}

export function requireSessionSecret(): string {
  const secret = process.env['SESSION_SECRET'];
  if (!secret || secret.length < 16) {
    throw new Error(
      'SESSION_SECRET environment variable is required (min 16 chars)',
    );
  }
  return secret;
}

export function deviceSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const raw: unknown = req.signedCookies?.[SESSION_COOKIE];
  if (typeof raw === 'string' && UUID_RE.test(raw)) {
    req.ownerId = raw;
    req.ownerIsNew = false;
  } else {
    // Ephemeral id: matches no stored rows and is not persisted unless the
    // request creates data (persistOwnerCookie).
    req.ownerId = randomUUID();
    req.ownerIsNew = true;
  }
  next();
}

/** Resolves the account session (if any) before the guest fallback is used. */
export async function accountSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token: unknown = req.cookies?.[AUTH_COOKIE];
  if (typeof token === 'string' && token) {
    const session = token.length <= 128 ? await findSession(token) : null;
    if (session) {
      req.user = session.user;
      req.authTokenHash = session.tokenHash;
      req.authSessionId = session.sessionId;
    } else {
      req.authExpired = true;
    }
  }
  next();
}

export function authCookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    expires,
  };
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });
}

/**
 * Persists the request's guest owner id in the cookie if the visitor did not
 * have one yet. Call this only from handlers that create guest-owned data.
 */
export function persistOwnerCookie(req: Request, res: Response): void {
  if (!req.ownerIsNew || !req.ownerId) return;
  res.cookie(SESSION_COOKIE, req.ownerId, {
    signed: true,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ONE_YEAR_MS,
  });
  req.ownerIsNew = false;
}

/** Returns the guest owner id; the session middleware guarantees it exists. */
export function getOwnerId(req: Request): string {
  if (!req.ownerId) throw new Error('deviceSession middleware not applied');
  return req.ownerId;
}

/** Account owner when signed in, otherwise the browser's guest owner. */
export function getOwner(req: Request): Owner {
  if (req.user) return { kind: 'user', userId: req.user.id };
  return { kind: 'guest', ownerId: getOwnerId(req) };
}

/** Rate-limit key: per account when signed in, per guest browser otherwise. */
export function quotaKey(req: Request): string {
  return req.user ? `user:${req.user.id}` : `guest:${getOwnerId(req)}`;
}

/**
 * Account data routes refuse to silently fall back to guest data while a
 * stale account cookie is present, so the client notices the expiry.
 */
export function rejectExpiredSession(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.authExpired) {
    res.status(401).json({
      error: 'Your sign-in session has expired',
      code: 'session_expired',
    });
    return;
  }
  next();
}

/** Account-specific responses must never be cached or indexed. */
export function privateNoStore(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
}
