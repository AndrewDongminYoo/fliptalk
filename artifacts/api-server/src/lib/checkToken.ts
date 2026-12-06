import { createHmac } from 'node:crypto';
import { safeEqual, sha256 } from './authSessions';
import { requireSessionSecret } from '../middlewares/session';

const CHECK_TOKEN_TTL_MS = 10 * 60 * 1000;

export type CheckTokenPayload = Readonly<{
  ownerKey: string;
  originalText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
}>;

function digestPayload(payload: CheckTokenPayload, expMs: number): string {
  const canonical = JSON.stringify([
    payload.ownerKey,
    payload.sourceLang,
    payload.targetLang,
    payload.originalText,
    payload.translatedText,
    expMs,
  ]);
  return sha256(canonical);
}

function signDigest(expMs: number, digest: string): string {
  return createHmac('sha256', requireSessionSecret())
    .update(`ft-check-v1:${expMs}:${digest}`)
    .digest('base64url');
}

/**
 * Signs a short-lived token binding a /api/translate/check result to its
 * caller, language pair, original text, and forward translation.
 */
export function signCheckToken(
  payload: CheckTokenPayload,
  nowMs: number = Date.now(),
): string {
  const expMs = nowMs + CHECK_TOKEN_TTL_MS;
  const digest = digestPayload(payload, expMs);
  const sig = signDigest(expMs, digest);
  return `v1.${expMs}.${sig}`;
}

export function verifyCheckToken(
  token: string,
  payload: CheckTokenPayload,
  nowMs: number = Date.now(),
): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const expMs = Number(parts[1]);
  if (!Number.isSafeInteger(expMs) || expMs <= nowMs) return false;
  const expectedSig = signDigest(expMs, digestPayload(payload, expMs));
  return safeEqual(parts[2]!, expectedSig);
}
