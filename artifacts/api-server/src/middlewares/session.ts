import { createHmac, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { User } from '@workspace/db';
import { AUTH_COOKIE, findSession, safeEqual } from '../lib/authSessions';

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
const GUEST_TOKEN_HEADER = 'X-Guest-Token';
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
      /** Raw account token when authenticated via Authorization: Bearer. */
      authRawToken?: string;
      /** How the account session was authenticated, if signed in. */
      authTransport?: 'cookie' | 'bearer';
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

function signGuestToken(ownerId: string): string {
  const sig = createHmac('sha256', requireSessionSecret())
    .update(`ft-guest-v1:${ownerId}`)
    .digest('base64url');
  return `${ownerId}.${sig}`;
}

function verifyGuestToken(raw: string): string | null {
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const ownerId = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!UUID_RE.test(ownerId) || !sig) return null;
  const expected = createHmac('sha256', requireSessionSecret())
    .update(`ft-guest-v1:${ownerId}`)
    .digest('base64url');
  return safeEqual(sig, expected) ? ownerId : null;
}

export function deviceSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const rawCookie: unknown = req.signedCookies?.[SESSION_COOKIE];
  if (typeof rawCookie === 'string' && UUID_RE.test(rawCookie)) {
    req.ownerId = rawCookie;
    req.ownerIsNew = false;
    next();
    return;
  }
  const rawHeader = req.get(GUEST_TOKEN_HEADER);
  const verifiedHeader = rawHeader ? verifyGuestToken(rawHeader.trim()) : null;
  if (verifiedHeader) {
    req.ownerId = verifiedHeader;
    req.ownerIsNew = false;
    next();
    return;
  }
  // Ephemeral id: matches no stored rows and is not persisted unless the
  // request creates data (persistOwnerCookie).
  req.ownerId = randomUUID();
  req.ownerIsNew = true;
  next();
}

function parseBearerToken(req: Request): string | null {
  const header = req.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/** Resolves the account session (if any) before the guest fallback is used. */
export async function accountSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const cookieToken: unknown = req.cookies?.[AUTH_COOKIE];
  const bearerToken =
    typeof cookieToken === 'string' && cookieToken
      ? null
      : parseBearerToken(req);
  const token =
    typeof cookieToken === 'string' && cookieToken ? cookieToken : bearerToken;
  const transport =
    typeof cookieToken === 'string' && cookieToken ? 'cookie' : 'bearer';

  if (token) {
    const session = token.length <= 128 ? await findSession(token) : null;
    if (session) {
      req.user = session.user;
      req.authTokenHash = session.tokenHash;
      req.authSessionId = session.sessionId;
      req.authTransport = transport;
      if (transport === 'bearer') req.authRawToken = token;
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
  res.setHeader(GUEST_TOKEN_HEADER, signGuestToken(req.ownerId));
  req.ownerIsNew = false;
}

/** Returns the guest owner id; the session middleware guarantees it exists. */
function getOwnerId(req: Request): string {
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
  res.setHeader('Vary', 'Cookie, Authorization, X-Guest-Token');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
}
