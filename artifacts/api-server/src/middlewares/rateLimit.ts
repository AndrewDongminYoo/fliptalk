import type { NextFunction, Request, Response } from 'express';

/**
 * Small in-memory fixed-window limiter. Sufficient for a single API instance;
 * limits reset on restart, which is acceptable for abuse throttling.
 */
class WindowCounter {
  private buckets = new Map<string, { start: number; used: number }>();
  constructor(
    private readonly windowMs: number,
    private readonly max: number,
  ) {}

  /** Attempts to consume `cost` units for `key`; returns false if it would exceed the limit. */
  tryConsume(key: string, cost: number, now = Date.now()): boolean {
    let b = this.buckets.get(key);
    if (!b || now - b.start >= this.windowMs) {
      b = { start: now, used: 0 };
      this.buckets.set(key, b);
    }
    if (b.used + cost > this.max) return false;
    b.used += cost;
    if (this.buckets.size > 10_000) this.prune(now);
    return true;
  }

  private prune(now: number): void {
    for (const [k, b] of this.buckets) {
      if (now - b.start >= this.windowMs) this.buckets.delete(k);
    }
  }
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Translation limits (characters are what the translation provider bills for).
const translateReqPerSession = new WindowCounter(MINUTE, 60);
const translateReqPerIp = new WindowCounter(MINUTE, 120);
const translateCharsPerSession = new WindowCounter(HOUR, 20_000);
const translateCharsPerIp = new WindowCounter(HOUR, 40_000);
const translateCharsGlobal = new WindowCounter(
  DAY,
  Number(process.env['TRANSLATE_DAILY_CHAR_CAP']) || 200_000,
);

// General API request limit.
const apiReqPerIp = new WindowCounter(MINUTE, 600);

// Google sign-in starts (each creates a short-lived pending attempt row).
const loginStartsPerIp = new WindowCounter(
  10 * MINUTE,
  Number(process.env['AUTH_LOGIN_STARTS_PER_10_MIN']) || 30,
);

function tooMany(res: Response, message: string): void {
  res.setHeader('Retry-After', '60');
  res.status(429).json({ error: message });
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function apiRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!apiReqPerIp.tryConsume(clientIp(req), 1)) {
    tooMany(res, 'Too many requests');
    return;
  }
  next();
}

/** Returns false when this IP started too many sign-in attempts recently. */
export function consumeLoginAttempt(req: Request): boolean {
  return loginStartsPerIp.tryConsume(clientIp(req), 1);
}

/**
 * Checks and records translation usage. `quotaKey` identifies the account
 * (signed in) or the guest browser; IP and global caps always apply. Returns false (after sending a 429)
 * when the caller exceeded a per-session, per-IP or global cap.
 */
export function consumeTranslationQuota(
  req: Request,
  res: Response,
  quotaKey: string,
  chars: number,
): boolean {
  const ip = clientIp(req);
  if (
    !translateReqPerSession.tryConsume(quotaKey, 1) ||
    !translateReqPerIp.tryConsume(ip, 1)
  ) {
    tooMany(res, 'Too many translation requests, please slow down');
    return false;
  }
  if (
    !translateCharsPerSession.tryConsume(quotaKey, chars) ||
    !translateCharsPerIp.tryConsume(ip, chars)
  ) {
    tooMany(res, 'Translation limit reached, please try again later');
    return false;
  }
  if (!translateCharsGlobal.tryConsume('global', chars)) {
    tooMany(res, 'Translation service is temporarily unavailable');
    return false;
  }
  return true;
}
