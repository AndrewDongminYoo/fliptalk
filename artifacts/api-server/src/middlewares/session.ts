import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Anonymous per-device session.
 *
 * The app has no user accounts: a device (the shared screen two people talk
 * over) is the unit of ownership. Each browser receives an opaque random
 * owner id in a signed, httpOnly, SameSite=Lax cookie, and all conversation
 * data is scoped to that id server-side. Without the cookie (e.g. a different
 * browser, a script, or a cross-site page) no existing data is reachable.
 *
 * The cookie is only issued when a conversation is created (see
 * persistOwnerCookie). A cookie-less request otherwise gets a throwaway id that
 * owns nothing, so concurrent first-visit requests can never overwrite each
 * other's cookie and orphan a freshly created conversation.
 */

export const SESSION_COOKIE = 'ft_sid';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ownerId?: string;
      ownerIsNew?: boolean;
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
  res: Response,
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

/**
 * Persists the request's owner id in the session cookie if the visitor did not
 * have one yet. Call this only from handlers that create owned data.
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

/** Returns the authenticated owner id; the session middleware guarantees it exists. */
export function getOwnerId(req: Request): string {
  if (!req.ownerId) throw new Error('deviceSession middleware not applied');
  return req.ownerId;
}
