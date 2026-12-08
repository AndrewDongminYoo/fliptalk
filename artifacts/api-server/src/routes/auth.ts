import { createHash } from 'node:crypto';
import { Router, type IRouter, type Request, type Response } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  db,
  authConsumedAppleTokensTable,
  authLoginAttemptsTable,
  authMobileExchangeCodesTable,
  authSessionsTable,
  conversationsTable,
  usersTable,
} from '@workspace/db';
import {
  ExchangeMobileAuthCodeBody,
  ExchangeMobileAuthCodeResponse,
  GetAuthSessionQueryParams,
  GetAuthSessionResponse,
  ImportGuestHistoryBody,
  DeleteAccountBody,
  ImportGuestHistoryResponse,
  LogoutAllDevicesBody,
  LogoutAllDevicesResponse,
  LogoutBody,
  ListAuthSessionsResponse,
  RevokeAuthSessionBody,
  RevokeAuthSessionParams,
  SignInWithAppleMobileBody,
  SignInWithAppleMobileResponse,
  StartAuthSessionBody,
} from '@workspace/api-zod';
import {
  AppleNotConfiguredError,
  AppleTokenError,
  verifyAppleIdentityToken,
} from '../lib/apple';
import {
  AUTH_COOKIE,
  createSession,
  csrfTokenFor,
  listActiveSessionsForUser,
  randomToken,
  revokeAllSessionsForUser,
  revokeSessionForUser,
  revokeSessionByToken,
  safeEqual,
  sha256,
} from '../lib/authSessions';
import { pruneExpiredLoginAttempts } from '../lib/authCleanup';
import {
  GOOGLE_SCOPES,
  GoogleNotConfiguredError,
  callbackUrl,
  getGoogleConfig,
  isGoogleConfigured,
  oidc,
  publicOrigin,
} from '../lib/google';
import {
  authCookieOptions,
  clearAuthCookie,
  getOwner,
  privateNoStore,
} from '../middlewares/session';
import {
  createOwnedConversation,
  loadOwnedConversation,
} from './conversations';
import { consumeLoginAttempt } from '../middlewares/rateLimit';
import { requireSameOrigin } from '../lib/origins';
import { describeUserAgent } from '../lib/userAgent';
import { LANGUAGES } from '../lib/translator';

const router: IRouter = Router();
router.use('/auth', privateNoStore);

const BROWSER_COOKIE = 'ft_oauth';
const BROWSER_COOKIE_PATH = '/api/auth/google';
const ATTEMPT_TTL_MS = 10 * 60 * 1000;
const MOBILE_EXCHANGE_TTL_MS = 60 * 1000;
const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_MOBILE_REDIRECT_URI = 'fliptalk://auth/callback';

function allowedMobileRedirectUris(): Set<string> {
  const extra = (process.env['ALLOWED_MOBILE_REDIRECT_URIS'] ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  return new Set([DEFAULT_MOBILE_REDIRECT_URI, ...extra]);
}

function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function appendQuery(baseUrl: string, key: string, value: string): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

/** Only these same-origin app paths may be returned to after sign-in. */
function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string') return '/account';
  if (/^\/(?:history(?:\/\d{1,12})?|account)?$/.test(value)) return value;
  return '/account';
}

function authErrorRedirect(
  res: Response,
  code: string,
  mobileRedirectUri?: string | null,
): void {
  if (mobileRedirectUri) {
    res.redirect(303, appendQuery(mobileRedirectUri, 'auth_error', code));
    return;
  }
  res.redirect(303, `/account?auth_error=${encodeURIComponent(code)}`);
}

function csrfOk(req: Request, token: string | undefined): boolean {
  if (req.authTransport === 'bearer') return true;
  return (
    typeof token === 'string' &&
    !!req.authTokenHash &&
    safeEqual(token, csrfTokenFor(req.authTokenHash))
  );
}

async function guestCount(req: Request): Promise<number> {
  if (req.ownerIsNew || !req.ownerId) return 0;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversationsTable)
    .where(
      and(
        eq(conversationsTable.ownerId, req.ownerId),
        isNull(conversationsTable.userId),
      ),
    );
  return row?.n ?? 0;
}

/** The session answer, reported for exactly the identity of `req`. */
async function sessionBody(
  req: Request,
  conversation?: ConversationDetail | null,
) {
  const user = req.user;
  return GetAuthSessionResponse.parse({
    authenticated: !!user,
    googleConfigured: isGoogleConfigured(),
    expired: !!req.authExpired,
    user: user
      ? {
          id: user.id,
          email: user.email,
          name: user.name,
          picture: user.picture,
        }
      : null,
    csrfToken: req.authTokenHash ? csrfTokenFor(req.authTokenHash) : null,
    guestConversationCount: user ? await guestCount(req) : 0,
    ...(conversation !== undefined && { conversation }),
  });
}

type ConversationDetail = NonNullable<
  Awaited<ReturnType<typeof loadOwnedConversation>>
>;

router.get('/auth/session', async (req, res): Promise<void> => {
  if (req.authExpired) clearAuthCookie(res);
  // The remembered conversation is resolved under exactly the identity this
  // response reports, so the client can show it without a second round trip.
  // An expired account cookie never falls back to guest data here, and a
  // visitor without a guest cookie owns nothing. Malformed ids are ignored:
  // this endpoint always succeeds.
  const query = GetAuthSessionQueryParams.safeParse(req.query);
  const conversationId = query.success ? query.data.conversationId : undefined;
  let conversation: ConversationDetail | null | undefined;
  if (conversationId !== undefined) {
    conversation =
      req.authExpired || (!req.user && req.ownerIsNew)
        ? null
        : await loadOwnedConversation(getOwner(req), conversationId);
  }
  res.json(await sessionBody(req, conversation));
});

// First screen without a remembered conversation: report the identity and
// start its conversation in the same request (GitHub #3). The conversation is
// created under exactly the identity reported, and an expired account cookie
// never falls back to creating guest data.
router.post('/auth/session', async (req, res): Promise<void> => {
  const parsed = StartAuthSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  let conversation: ConversationDetail | null = null;
  if (req.authExpired) {
    clearAuthCookie(res);
  } else {
    // Device preferences can outlive the supported language list. Validate
    // locally so the browser need not fetch that list before its first lookup.
    const pair = parsed.data;
    const supported = (code: string) =>
      LANGUAGES.some((language) => language.code === code);
    const languages =
      supported(pair.topLang) && supported(pair.bottomLang)
        ? pair
        : { topLang: 'EN-US', bottomLang: 'KO' };
    const conv = await createOwnedConversation(req, res, {
      ...pair,
      ...languages,
    });
    conversation = { ...conv, messages: [] };
  }
  res.json(await sessionBody(req, conversation));
});

router.get('/auth/google/start', async (req, res): Promise<void> => {
  const isMobile = req.query['client'] === 'mobile';
  const rawMobileRedirect =
    typeof req.query['redirect_uri'] === 'string'
      ? req.query['redirect_uri'].trim()
      : '';
  const rawMobileChallenge =
    typeof req.query['code_challenge'] === 'string'
      ? req.query['code_challenge'].trim()
      : '';
  let mobileRedirectUri: string | null = null;
  let mobileCodeChallenge: string | null = null;

  if (isMobile) {
    if (
      !allowedMobileRedirectUris().has(rawMobileRedirect) ||
      !PKCE_CHALLENGE_RE.test(rawMobileChallenge)
    ) {
      res.status(400).json({
        error: 'Invalid mobile sign-in redirect_uri or code_challenge',
        code: 'invalid_mobile_auth',
      });
      return;
    }
    mobileRedirectUri = rawMobileRedirect;
    mobileCodeChallenge = rawMobileChallenge;
  }

  const returnTo = safeReturnTo(req.query['returnTo']);
  if (!isGoogleConfigured())
    return authErrorRedirect(res, 'unconfigured', mobileRedirectUri);

  // The browser-binding cookie must be set on the same host Google redirects
  // back to, so bounce to the canonical origin first if needed.
  const origin = new URL(publicOrigin()!);
  if (req.hostname && req.hostname !== origin.hostname) {
    const bounce = new URL('/api/auth/google/start', origin.origin);
    if (isMobile && mobileRedirectUri && mobileCodeChallenge) {
      bounce.searchParams.set('client', 'mobile');
      bounce.searchParams.set('redirect_uri', mobileRedirectUri);
      bounce.searchParams.set('code_challenge', mobileCodeChallenge);
    } else {
      bounce.searchParams.set('returnTo', returnTo);
    }
    res.redirect(303, bounce.href);
    return;
  }
  if (!consumeLoginAttempt(req))
    return authErrorRedirect(res, 'rate_limited', mobileRedirectUri);

  let config: oidc.Configuration;
  try {
    config = await getGoogleConfig();
  } catch (err) {
    if (err instanceof GoogleNotConfiguredError)
      return authErrorRedirect(res, 'unconfigured', mobileRedirectUri);
    req.log.warn(
      { err: { name: (err as Error).name } },
      'Google discovery failed',
    );
    return authErrorRedirect(res, 'provider', mobileRedirectUri);
  }

  // Reuse the binding value so parallel sign-in tabs don't invalidate each other.
  const existing: unknown = req.cookies?.[BROWSER_COOKIE];
  const binding =
    typeof existing === 'string' && /^[\w-]{43}$/.test(existing)
      ? existing
      : randomToken();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

  // Opportunistic cleanup; the periodic job covers quiet periods.
  await pruneExpiredLoginAttempts();
  await db.insert(authLoginAttemptsTable).values({
    stateHash: sha256(state),
    browserHash: sha256(binding),
    codeVerifier,
    nonce,
    returnTo,
    mobileRedirectUri,
    mobileCodeChallenge,
    expiresAt: new Date(Date.now() + ATTEMPT_TTL_MS),
  });

  res.cookie(BROWSER_COOKIE, binding, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: BROWSER_COOKIE_PATH,
    maxAge: ATTEMPT_TTL_MS,
  });
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl(),
    scope: GOOGLE_SCOPES,
    response_type: 'code',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  res.redirect(303, url.href);
});

router.get('/auth/google/callback', async (req, res): Promise<void> => {
  const state =
    typeof req.query['state'] === 'string' ? req.query['state'] : '';
  const providerError =
    typeof req.query['error'] === 'string' ? req.query['error'] : null;

  // Consume the attempt exactly once, whatever the outcome (replay protection).
  const [attempt] = state
    ? await db
        .delete(authLoginAttemptsTable)
        .where(eq(authLoginAttemptsTable.stateHash, sha256(state)))
        .returning()
    : [];

  const mobileRedirect = attempt?.mobileRedirectUri ?? null;
  if (providerError) {
    return authErrorRedirect(
      res,
      providerError === 'access_denied' ? 'cancelled' : 'provider',
      mobileRedirect,
    );
  }
  const binding: unknown = req.cookies?.[BROWSER_COOKIE];
  if (
    !attempt ||
    attempt.expiresAt.getTime() <= Date.now() ||
    typeof binding !== 'string' ||
    !safeEqual(sha256(binding), attempt.browserHash)
  ) {
    return authErrorRedirect(res, 'invalid', mobileRedirect);
  }

  let claims: oidc.IDToken | undefined;
  try {
    const config = await getGoogleConfig();
    const current = new URL(callbackUrl());
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === 'string') current.searchParams.set(k, v);
    }
    const tokens = await oidc.authorizationCodeGrant(config, current, {
      pkceCodeVerifier: attempt.codeVerifier,
      expectedNonce: attempt.nonce,
      expectedState: state,
      idTokenExpected: true,
    });
    claims = tokens.claims();
  } catch (err) {
    if (err instanceof GoogleNotConfiguredError)
      return authErrorRedirect(res, 'unconfigured', mobileRedirect);
    // Never log codes, tokens or provider response bodies.
    const e = err as { name?: string; code?: string };
    req.log.warn(
      { err: { name: e.name, code: e.code } },
      'Google sign-in failed',
    );
    const network =
      e.name === 'TypeError' ||
      e.name === 'AbortError' ||
      e.name === 'TimeoutError';
    return authErrorRedirect(
      res,
      network ? 'provider' : 'invalid',
      mobileRedirect,
    );
  }
  if (!claims?.sub || !claims.iss)
    return authErrorRedirect(res, 'invalid', mobileRedirect);

  const str = (v: unknown) =>
    typeof v === 'string' && v ? v.slice(0, 500) : null;
  const profile = {
    email: claims['email_verified'] === true ? str(claims['email']) : null,
    name: str(claims['name']),
    picture: str(claims['picture']),
  };
  const [user] = await db
    .insert(usersTable)
    .values({ issuer: claims.iss, subject: claims.sub, ...profile })
    .onConflictDoUpdate({
      target: [usersTable.issuer, usersTable.subject],
      set: { ...profile, updatedAt: new Date() },
    })
    .returning();

  res.clearCookie(BROWSER_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: BROWSER_COOKIE_PATH,
  });

  if (attempt.mobileRedirectUri && attempt.mobileCodeChallenge) {
    const code = randomToken();
    await db.insert(authMobileExchangeCodesTable).values({
      codeHash: sha256(code),
      userId: user!.id,
      codeChallenge: attempt.mobileCodeChallenge,
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
      expiresAt: new Date(Date.now() + MOBILE_EXCHANGE_TTL_MS),
    });
    res.redirect(303, appendQuery(attempt.mobileRedirectUri, 'code', code));
    return;
  }

  // Rotate: any previous session on this browser is revoked, a fresh token issued.
  const previous: unknown = req.cookies?.[AUTH_COOKIE];
  if (typeof previous === 'string' && previous)
    await revokeSessionByToken(previous);
  const session = await createSession(user!.id, req.get('user-agent'));
  res.cookie(AUTH_COOKIE, session.token, authCookieOptions(session.expiresAt));
  // Lets the client record a completed sign-in; it strips the marker on load.
  res.redirect(303, `${attempt.returnTo}?auth=signed_in`);
});

router.post('/auth/mobile/exchange', async (req, res): Promise<void> => {
  const parsed = ExchangeMobileAuthCodeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid exchange code or verifier',
      code: 'invalid_exchange',
    });
    return;
  }
  const expectedChallenge = sha256Base64Url(parsed.data.codeVerifier);
  const [row] = await db
    .delete(authMobileExchangeCodesTable)
    .where(
      and(
        eq(authMobileExchangeCodesTable.codeHash, sha256(parsed.data.code)),
        eq(authMobileExchangeCodesTable.codeChallenge, expectedChallenge),
        gt(authMobileExchangeCodesTable.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!row) {
    res.status(400).json({
      error: 'Invalid or expired exchange code',
      code: 'invalid_exchange',
    });
    return;
  }
  const session = await createSession(
    row.userId,
    req.get('user-agent') ?? row.userAgent ?? undefined,
  );
  res.json(
    ExchangeMobileAuthCodeResponse.parse({
      token: session.token,
      expiresAt: session.expiresAt,
    }),
  );
});

router.post('/auth/apple/mobile', async (req, res): Promise<void> => {
  if (!consumeLoginAttempt(req)) {
    res.status(429).json({
      error: 'Too many sign-in attempts. Please wait and try again.',
      code: 'rate_limited',
    });
    return;
  }
  const parsed = SignInWithAppleMobileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid Apple sign-in payload',
      code: 'invalid_apple_token',
    });
    return;
  }
  let verified;
  try {
    verified = await verifyAppleIdentityToken(
      parsed.data.identityToken,
      parsed.data.nonce,
    );
  } catch (err) {
    if (err instanceof AppleNotConfiguredError) {
      res.status(503).json({
        error: 'Sign in with Apple is not configured',
        code: 'unconfigured',
      });
      return;
    }
    if (err instanceof AppleTokenError) {
      res.status(400).json({
        error: 'Invalid Apple identity token',
        code: 'invalid_apple_token',
      });
      return;
    }
    throw err;
  }

  await pruneExpiredLoginAttempts();
  const consumed = await db
    .insert(authConsumedAppleTokensTable)
    .values({
      tokenHash: sha256(
        `${verified.issuer}\0${verified.subject}\0${verified.nonceHash}`,
      ),
      expiresAt: verified.expiresAt,
    })
    .onConflictDoNothing()
    .returning({ tokenHash: authConsumedAppleTokensTable.tokenHash });
  if (consumed.length === 0) {
    res.status(400).json({
      error: 'Apple identity token has already been used',
      code: 'invalid_apple_token',
    });
    return;
  }

  const trimmedName = parsed.data.fullName?.trim() || null;
  const [user] = await db
    .insert(usersTable)
    .values({
      issuer: verified.issuer,
      subject: verified.subject,
      email: verified.email,
      name: trimmedName,
      picture: null,
    })
    .onConflictDoUpdate({
      target: [usersTable.issuer, usersTable.subject],
      set: {
        ...(verified.email !== null ? { email: verified.email } : {}),
        ...(trimmedName !== null ? { name: trimmedName } : {}),
        updatedAt: new Date(),
      },
    })
    .returning();

  const session = await createSession(user!.id, req.get('user-agent'));
  res.json(
    SignInWithAppleMobileResponse.parse({
      token: session.token,
      expiresAt: session.expiresAt,
    }),
  );
});

router.post('/auth/logout', async (req, res): Promise<void> => {
  const parsed = LogoutBody.safeParse(req.body ?? {});
  const token =
    req.authTransport === 'bearer'
      ? req.authRawToken
      : req.cookies?.[AUTH_COOKIE];
  if (req.authTokenHash) {
    if (!parsed.success || !csrfOk(req, parsed.data.csrfToken)) {
      res.status(403).json({ error: 'CSRF check failed', code: 'csrf_failed' });
      return;
    }
    if (typeof token === 'string' && token) await revokeSessionByToken(token);
  }
  // No live session: nothing to revoke, just make sure the cookie is gone.
  clearAuthCookie(res);
  res.sendStatus(204);
});

function requireSignedIn(req: Request, res: Response): boolean {
  if (req.user && req.authTokenHash) return true;
  if (req.authExpired) clearAuthCookie(res);
  res.status(401).json({
    error: 'Sign in first',
    code: req.authExpired ? 'session_expired' : 'not_signed_in',
  });
  return false;
}

router.post(
  '/auth/logout-all',
  requireSameOrigin,
  async (req, res): Promise<void> => {
    if (!requireSignedIn(req, res)) return;
    const parsed = LogoutAllDevicesBody.safeParse(req.body ?? {});
    if (!parsed.success || !csrfOk(req, parsed.data.csrfToken)) {
      res.status(403).json({ error: 'CSRF check failed', code: 'csrf_failed' });
      return;
    }
    const revoked = await revokeAllSessionsForUser(req.user!.id);
    req.log.info({ revoked }, 'All sessions revoked');
    clearAuthCookie(res);
    res.json(LogoutAllDevicesResponse.parse({ revoked }));
  },
);

router.get('/auth/sessions', async (req, res): Promise<void> => {
  if (!requireSignedIn(req, res)) return;
  const rows = await listActiveSessionsForUser(req.user!.id);
  res.json(
    ListAuthSessionsResponse.parse({
      sessions: rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        lastSeenAt: r.lastSeenAt,
        ...describeUserAgent(r.userAgent),
        current: r.id === req.authSessionId,
      })),
    }),
  );
});

router.delete(
  '/auth/sessions/:sessionId',
  requireSameOrigin,
  async (req, res): Promise<void> => {
    if (!requireSignedIn(req, res)) return;
    const parsed = RevokeAuthSessionBody.safeParse(req.body ?? {});
    if (!parsed.success || !csrfOk(req, parsed.data.csrfToken)) {
      res.status(403).json({ error: 'CSRF check failed', code: 'csrf_failed' });
      return;
    }
    const params = RevokeAuthSessionParams.safeParse(req.params);
    if (!params.success || params.data.sessionId <= 0) {
      res.status(404).json({ error: 'Session not found', code: 'not_found' });
      return;
    }
    if (params.data.sessionId === req.authSessionId) {
      res.status(400).json({
        error: 'Use logout to end the current session',
        code: 'current_session',
      });
      return;
    }
    const ok = await revokeSessionForUser(req.user!.id, params.data.sessionId);
    if (!ok) {
      res.status(404).json({ error: 'Session not found', code: 'not_found' });
      return;
    }
    req.log.info('Session revoked');
    res.sendStatus(204);
  },
);

router.delete(
  '/auth/account',
  requireSameOrigin,
  async (req, res): Promise<void> => {
    if (!requireSignedIn(req, res)) return;
    const parsed = DeleteAccountBody.safeParse(req.body);
    if (!parsed.success || !csrfOk(req, parsed.data.csrfToken)) {
      res.status(403).json({ error: 'CSRF check failed', code: 'csrf_failed' });
      return;
    }
    if (parsed.data.confirm !== true) {
      res.status(400).json({
        error: 'Explicit confirmation is required',
        code: 'confirmation_required',
      });
      return;
    }
    const userId = req.user!.id;
    await db.transaction(async (tx) => {
      // Explicit deletes (rather than relying only on FK cascades) so the
      // outcome doesn't depend on how the constraints were migrated.
      await tx
        .delete(conversationsTable)
        .where(eq(conversationsTable.userId, userId));
      await tx
        .delete(authSessionsTable)
        .where(eq(authSessionsTable.userId, userId));
      await tx.delete(usersTable).where(eq(usersTable.id, userId));
    });
    req.log.info('Account deleted');
    clearAuthCookie(res);
    res.sendStatus(204);
  },
);

router.post('/auth/import-guest-history', async (req, res): Promise<void> => {
  if (!req.user || !req.authTokenHash) {
    res.status(401).json({
      error: 'Sign in to import guest history',
      code: req.authExpired ? 'session_expired' : 'not_signed_in',
    });
    return;
  }
  const parsed = ImportGuestHistoryBody.safeParse(req.body);
  if (!parsed.success || !csrfOk(req, parsed.data.csrfToken)) {
    res.status(403).json({ error: 'CSRF check failed', code: 'csrf_failed' });
    return;
  }
  if (parsed.data.consent !== true) {
    res.status(400).json({
      error: 'Explicit consent is required',
      code: 'consent_required',
    });
    return;
  }
  // Only rows owned by this browser's *signed, pre-existing* guest cookie.
  if (req.ownerIsNew || !req.ownerId) {
    res.json(ImportGuestHistoryResponse.parse({ imported: 0 }));
    return;
  }
  const guestId = req.ownerId;
  const userId = req.user.id;
  const moved = await db.transaction(async (tx) =>
    tx
      .update(conversationsTable)
      .set({ userId, ownerId: null })
      .where(
        and(
          eq(conversationsTable.ownerId, guestId),
          isNull(conversationsTable.userId),
        ),
      )
      .returning({ id: conversationsTable.id }),
  );
  req.log.info({ imported: moved.length }, 'Guest history imported');
  res.json(ImportGuestHistoryResponse.parse({ imported: moved.length }));
});

export default router;
