import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { safeEqual } from './authSessions';

export const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS_URL = new URL('https://appleid.apple.com/auth/keys');

export class AppleNotConfiguredError extends Error {}
export class AppleTokenError extends Error {}

let remoteJwks: JWTVerifyGetKey | null = null;
let testJwks: JWTVerifyGetKey | null = null;

export function allowedAppleClientIds(): string[] {
  const raw = process.env['APPLE_CLIENT_IDS'] ?? '';
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isAppleConfigured(): boolean {
  return allowedAppleClientIds().length > 0;
}

export function setAppleJwksForTest(jwks: JWTVerifyGetKey | null): void {
  testJwks = jwks;
}

function getAppleJwks(): JWTVerifyGetKey {
  if (testJwks) return testJwks;
  remoteJwks ??= createRemoteJWKSet(APPLE_JWKS_URL);
  return remoteJwks;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export type VerifiedAppleIdentity = Readonly<{
  issuer: string;
  subject: string;
  email: string | null;
  nonceHash: string;
  expiresAt: Date;
}>;

/**
 * Verifies a Sign in with Apple identity token against Apple's JWKS,
 * configured client IDs (audiences), issuer, expiry, and SHA-256 hex nonce.
 */
export async function verifyAppleIdentityToken(
  identityToken: string,
  rawNonce: string,
): Promise<VerifiedAppleIdentity> {
  const audiences = allowedAppleClientIds();
  if (audiences.length === 0) {
    throw new AppleNotConfiguredError('APPLE_CLIENT_IDS is not configured');
  }

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(identityToken, getAppleJwks(), {
      issuer: APPLE_ISSUER,
      audience: audiences,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AppleTokenError('Invalid Apple identity token');
  }

  const subject = typeof payload['sub'] === 'string' ? payload['sub'] : '';
  const tokenNonce =
    typeof payload['nonce'] === 'string' ? payload['nonce'] : '';
  if (!subject || !tokenNonce) {
    throw new AppleTokenError('Apple identity token missing sub or nonce');
  }

  const expectedNonce = sha256Hex(rawNonce);
  if (!safeEqual(tokenNonce.toLowerCase(), expectedNonce)) {
    throw new AppleTokenError('Apple identity token nonce mismatch');
  }

  const emailVerified =
    payload['email_verified'] === true || payload['email_verified'] === 'true';
  const rawEmail =
    emailVerified && typeof payload['email'] === 'string' && payload['email']
      ? payload['email'].slice(0, 500)
      : null;

  const expSec = typeof payload['exp'] === 'number' ? payload['exp'] : null;
  const expiresAt =
    expSec !== null
      ? new Date(expSec * 1000)
      : new Date(Date.now() + 15 * 60 * 1000);

  return {
    issuer: APPLE_ISSUER,
    subject,
    email: rawEmail,
    nonceHash: expectedNonce,
    expiresAt,
  };
}
