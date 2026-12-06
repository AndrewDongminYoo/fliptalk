import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inArray } from 'drizzle-orm';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { FakeGoogle } from './fake-google';

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
process.env['AUTH_LOGIN_STARTS_PER_10_MIN'] = '1000';

const google = new FakeGoogle();
let origin = '';
let server: Server;
let app: typeof import('../src/app').default;
let dbm: typeof import('@workspace/db');
let appleLib: typeof import('../src/lib/apple');
const createdUsers = new Set<number>();
const createdConvs = new Set<number>();
const runId = Math.random().toString(36).slice(2);

function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class MobileClient {
  bearerToken: string | null = null;
  guestToken: string | null = null;

  async req(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.bearerToken && !headers.has('authorization')) {
      headers.set('authorization', `Bearer ${this.bearerToken}`);
    }
    if (this.guestToken && !headers.has('x-guest-token')) {
      headers.set('x-guest-token', this.guestToken);
    }
    if (init.body && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    const res = await fetch(`${origin}${path}`, {
      ...init,
      headers,
      redirect: 'manual',
    });
    const issuedGuest = res.headers.get('x-guest-token');
    if (issuedGuest) this.guestToken = issuedGuest;
    return res;
  }

  async json<T = any>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ status: number; body: T; res: Response }> {
    const res = await this.req(path, init);
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, res };
  }

  async createConversation(): Promise<number> {
    const r = await this.json('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ topLang: 'EN-US', bottomLang: 'KO' }),
    });
    assert.equal(r.status, 201);
    createdConvs.add(r.body.id);
    return r.body.id;
  }

  async signInWithGoogle(
    opts: Parameters<FakeGoogle['issueCode']>[1] = {},
    redirectUri = 'fliptalk://auth/callback',
  ): Promise<{ token: string; exchangeCode: string; codeVerifier: string }> {
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = sha256Base64Url(codeVerifier);
    const start = await this.req(
      `/api/auth/google/start?client=mobile&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(codeChallenge)}`,
    );
    assert.equal(start.status, 303);
    const authBrowserCookie = start.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const authorizeUrl = start.headers.get('location')!;
    const { code, state } = google.issueCode(authorizeUrl, opts);
    const cb = await this.req(
      `/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
      { headers: { cookie: authBrowserCookie } },
    );
    assert.equal(cb.status, 303);
    const cbLocation = new URL(cb.headers.get('location')!);
    assert.equal(
      `${cbLocation.protocol}//${cbLocation.host}${cbLocation.pathname}`,
      redirectUri,
    );
    const exchangeCode = cbLocation.searchParams.get('code');
    assert.ok(exchangeCode, 'expected one-time mobile exchange code');

    const exchanged = await this.json('/api/auth/mobile/exchange', {
      method: 'POST',
      body: JSON.stringify({ code: exchangeCode, codeVerifier }),
    });
    assert.equal(exchanged.status, 200);
    assert.equal(typeof exchanged.body.token, 'string');
    this.bearerToken = exchanged.body.token;
    const session = await this.json('/api/auth/session');
    if (session.body.user) createdUsers.add(session.body.user.id);
    return { token: exchanged.body.token, exchangeCode, codeVerifier };
  }
}

before(async () => {
  await google.start();
  process.env['GOOGLE_CLIENT_ID'] = google.clientId;
  process.env['GOOGLE_CLIENT_SECRET'] = google.clientSecret;
  process.env['GOOGLE_ISSUER_URL'] = google.issuer;
  dbm = await import('@workspace/db');
  appleLib = await import('../src/lib/apple');
  app = (await import('../src/app')).default;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      origin = `http://127.0.0.1:${port}`;
      process.env['AUTH_PUBLIC_ORIGIN'] = origin;
      resolve();
    });
  });
});

after(async () => {
  appleLib.setAppleJwksForTest(null);
  if (createdConvs.size) {
    await dbm.db
      .delete(dbm.conversationsTable)
      .where(inArray(dbm.conversationsTable.id, [...createdConvs]));
  }
  if (createdUsers.size) {
    await dbm.db
      .delete(dbm.usersTable)
      .where(inArray(dbm.usersTable.id, [...createdUsers]));
  }
  server?.close();
  await google.stop();
  await dbm.pool.end();
});

describe('mobile Bearer auth and X-Guest-Token', () => {
  test('signed X-Guest-Token persists guest ownership across requests and rejects forged tokens', async () => {
    const mobile = new MobileClient();
    const convId = await mobile.createConversation();
    assert.ok(mobile.guestToken, 'expected X-Guest-Token header on creation');

    const own = await mobile.json(`/api/conversations/${convId}`);
    assert.equal(own.status, 200);
    assert.equal(own.body.id, convId);

    const forged = new MobileClient();
    forged.guestToken = `${mobile.guestToken.split('.')[0]}.forged-signature`;
    const denied = await forged.json(`/api/conversations/${convId}`);
    assert.equal(denied.status, 404);
  });

  test('mobile Google OAuth PKCE exchange issues Bearer token and rejects replay or wrong verifier', async () => {
    const mobile = new MobileClient();
    const { exchangeCode, codeVerifier } = await mobile.signInWithGoogle({
      sub: `mobile-google-${runId}`,
      email: `mobile-${runId}@example.com`,
      name: 'Mobile User',
    });

    // Replay of the same one-time code fails.
    const replay = await mobile.json('/api/auth/mobile/exchange', {
      method: 'POST',
      body: JSON.stringify({ code: exchangeCode, codeVerifier }),
    });
    assert.equal(replay.status, 400);

    // Wrong verifier fails for a fresh code.
    const verifier = randomBytes(32).toString('base64url');
    const start = await mobile.req(
      `/api/auth/google/start?client=mobile&redirect_uri=${encodeURIComponent('fliptalk://auth/callback')}&code_challenge=${encodeURIComponent(sha256Base64Url(verifier))}`,
    );
    assert.equal(start.status, 303);
    const authBrowserCookie = start.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const { code, state } = google.issueCode(start.headers.get('location')!, {
      sub: `mobile-google-${runId}`,
    });
    const cb = await mobile.req(
      `/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
      { headers: { cookie: authBrowserCookie } },
    );
    const freshCode = new URL(cb.headers.get('location')!).searchParams.get(
      'code',
    )!;
    const wrongVerifier = await mobile.json('/api/auth/mobile/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: freshCode,
        codeVerifier: randomBytes(32).toString('base64url'),
      }),
    });
    assert.equal(wrongVerifier.status, 400);

    // The wrong verifier must not have consumed the valid exchange code.
    const validAfterWrong = await mobile.json('/api/auth/mobile/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: freshCode,
        codeVerifier: verifier,
      }),
    });
    assert.equal(validAfterWrong.status, 200);
    assert.equal(typeof validAfterWrong.body.token, 'string');
  });

  test('mobile Google start rejects unallowlisted redirect_uri or missing code_challenge', async () => {
    const mobile = new MobileClient();
    const badRedirect = await mobile.json(
      `/api/auth/google/start?client=mobile&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&code_challenge=${encodeURIComponent(sha256Base64Url('a'.repeat(43)))}`,
    );
    assert.equal(badRedirect.status, 400);
    assert.equal(badRedirect.body.code, 'invalid_mobile_auth');

    const noChallenge = await mobile.json(
      `/api/auth/google/start?client=mobile&redirect_uri=${encodeURIComponent('fliptalk://auth/callback')}`,
    );
    assert.equal(noChallenge.status, 400);
    assert.equal(noChallenge.body.code, 'invalid_mobile_auth');
  });

  test('Bearer auth supports account routes without csrfToken, rejects foreign Origin, and returns 401 session_expired on invalid token', async () => {
    const mobile = new MobileClient();
    await mobile.signInWithGoogle({
      sub: `mobile-bearer-${runId}`,
      email: `bearer-${runId}@example.com`,
    });

    const convId = await mobile.createConversation();
    const got = await mobile.json(`/api/conversations/${convId}`);
    assert.equal(got.status, 200);

    // Foreign Origin is rejected even on Bearer requests.
    const foreignOrigin = await mobile.json('/api/auth/logout-all', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
      body: JSON.stringify({}),
    });
    assert.equal(foreignOrigin.status, 403);

    // Logout without csrfToken revokes the Bearer session.
    const out = await mobile.req('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(out.status, 204);

    // Revoked Bearer token gets 401 session_expired without guest fallback.
    const afterLogout = await mobile.json(`/api/conversations/${convId}`);
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.code, 'session_expired');
  });

  test('POST /api/auth/import-guest-history supports Bearer + X-Guest-Token with explicit consent', async () => {
    const mobile = new MobileClient();
    const guestConvId = await mobile.createConversation();
    assert.ok(mobile.guestToken);

    await mobile.signInWithGoogle({
      sub: `mobile-import-${runId}`,
      email: `import-${runId}@example.com`,
    });

    // Account cannot see the guest conversation yet.
    const beforeImport = await mobile.json(`/api/conversations/${guestConvId}`);
    assert.equal(beforeImport.status, 404);

    // Consent false is rejected.
    const noConsent = await mobile.json('/api/auth/import-guest-history', {
      method: 'POST',
      body: JSON.stringify({ consent: false }),
    });
    assert.equal(noConsent.status, 400);
    assert.equal(noConsent.body.code, 'consent_required');

    // Consent true moves the guest conversation into the account.
    const imported = await mobile.json('/api/auth/import-guest-history', {
      method: 'POST',
      body: JSON.stringify({ consent: true }),
    });
    assert.equal(imported.status, 200);
    assert.equal(imported.body.imported, 1);

    const afterImport = await mobile.json(`/api/conversations/${guestConvId}`);
    assert.equal(afterImport.status, 200);

    // Retry is idempotent and imports 0.
    const retry = await mobile.json('/api/auth/import-guest-history', {
      method: 'POST',
      body: JSON.stringify({ consent: true }),
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.imported, 0);
  });
});

describe('Sign in with Apple mobile endpoint', () => {
  test('verifies Apple JWKS ID token, audience, and nonce, and preserves name on repeat sign-in', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'apple-test-key';
    jwk.use = 'sig';
    jwk.alg = 'RS256';
    appleLib.setAppleJwksForTest(createLocalJWKSet({ keys: [jwk] }));
    const prevAppleIds = process.env['APPLE_CLIENT_IDS'];
    process.env['APPLE_CLIENT_IDS'] = 'com.fliptalk.mobile';

    try {
      const signAppleToken = (claims: {
        sub: string;
        aud?: string;
        nonce?: string;
        email?: string;
      }) =>
        new SignJWT({
          ...(claims.nonce ? { nonce: claims.nonce } : {}),
          ...(claims.email ? { email: claims.email } : {}),
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'apple-test-key' })
          .setIssuer('https://appleid.apple.com')
          .setAudience(claims.aud ?? 'com.fliptalk.mobile')
          .setSubject(claims.sub)
          .setIssuedAt()
          .setExpirationTime('10m')
          .sign(privateKey);

      const rawNonce = randomBytes(16).toString('base64url');
      const sub = `apple-sub-${runId}`;
      const validToken = await signAppleToken({
        sub,
        nonce: sha256Hex(rawNonce),
        email: `apple-${runId}@privaterelay.appleid.com`,
      });

      const mobile = new MobileClient();
      const first = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: validToken,
          nonce: rawNonce,
          fullName: 'Dongmin Yu',
        }),
      });
      assert.equal(first.status, 200);
      assert.equal(typeof first.body.token, 'string');
      mobile.bearerToken = first.body.token;

      const session1 = await mobile.json('/api/auth/session');
      assert.equal(session1.status, 200);
      assert.equal(session1.body.user.name, 'Dongmin Yu');
      createdUsers.add(session1.body.user.id);

      // Replaying the exact same Apple identity token + nonce is rejected.
      const replayedApple = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: validToken,
          nonce: rawNonce,
        }),
      });
      assert.equal(replayedApple.status, 400);
      assert.equal(replayedApple.body.code, 'invalid_apple_token');

      // Repeat sign-in without fullName preserves the existing name.
      const rawNonce2 = randomBytes(16).toString('base64url');
      const secondToken = await signAppleToken({
        sub,
        nonce: sha256Hex(rawNonce2),
      });
      const second = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: secondToken,
          nonce: rawNonce2,
        }),
      });
      assert.equal(second.status, 200);
      mobile.bearerToken = second.body.token;
      const session2 = await mobile.json('/api/auth/session');
      assert.equal(session2.body.user.name, 'Dongmin Yu');

      // Wrong nonce is rejected.
      const wrongNonce = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: validToken,
          nonce: 'wrong-nonce',
        }),
      });
      assert.equal(wrongNonce.status, 400);
      assert.equal(wrongNonce.body.code, 'invalid_apple_token');

      // Wrong audience is rejected.
      const wrongAudToken = await signAppleToken({
        sub,
        aud: 'com.other.app',
        nonce: sha256Hex(rawNonce),
      });
      const wrongAud = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: wrongAudToken,
          nonce: rawNonce,
        }),
      });
      assert.equal(wrongAud.status, 400);
      assert.equal(wrongAud.body.code, 'invalid_apple_token');

      // Unconfigured APPLE_CLIENT_IDS returns 503.
      delete process.env['APPLE_CLIENT_IDS'];
      const unconfigured = await mobile.json('/api/auth/apple/mobile', {
        method: 'POST',
        body: JSON.stringify({
          identityToken: validToken,
          nonce: rawNonce,
        }),
      });
      assert.equal(unconfigured.status, 503);
      assert.equal(unconfigured.body.code, 'unconfigured');
    } finally {
      appleLib.setAppleJwksForTest(null);
      if (prevAppleIds === undefined) delete process.env['APPLE_CLIENT_IDS'];
      else process.env['APPLE_CLIENT_IDS'] = prevAppleIds;
    }
  });
});

describe('check-to-save binding and idempotent message saves', () => {
  test('checkToken binds translate/check result to message save and idempotencyKey deduplicates retries', async () => {
    const prevKey = process.env['DEEPL_API_KEY'];
    const realFetch = globalThis.fetch;
    process.env['DEEPL_API_KEY'] = 'test-key:fx';
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('deepl.com')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const isForward = body.target_lang === 'KO';
        return new Response(
          JSON.stringify({
            translations: [
              {
                text: isForward ? '안녕하세요' : 'Hello',
                detected_source_language: isForward ? 'EN' : 'KO',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const mobile = new MobileClient();

      // A cookie-less guest without a durable owner does not get an un-savable
      // checkToken or a competing guest cookie from translate/check.
      const ephemeralCheck = await mobile.json('/api/translate/check', {
        method: 'POST',
        body: JSON.stringify({
          text: 'Hello',
          sourceLang: 'EN-US',
          targetLang: 'KO',
        }),
      });
      assert.equal(ephemeralCheck.status, 200);
      assert.equal(ephemeralCheck.body.checkToken, undefined);
      assert.equal(mobile.guestToken, null);

      const convId = await mobile.createConversation();
      assert.ok(mobile.guestToken, 'expected X-Guest-Token after conversation');

      const checked = await mobile.json('/api/translate/check', {
        method: 'POST',
        body: JSON.stringify({
          text: 'Hello',
          sourceLang: 'EN-US',
          targetLang: 'KO',
        }),
      });
      assert.equal(checked.status, 200);
      assert.equal(typeof checked.body.checkToken, 'string');

      // Tampering with translatedText rejects the checkToken.
      const tampered = await mobile.json(
        `/api/conversations/${convId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            speaker: 'bottom',
            originalText: 'Hello',
            translatedText: 'Tampered',
            sourceLang: 'EN-US',
            targetLang: 'KO',
            checkToken: checked.body.checkToken,
          }),
        },
      );
      assert.equal(tampered.status, 400);
      assert.equal(tampered.body.code, 'invalid_check_token');

      // Valid checkToken + idempotencyKey saves with 201.
      const idempotencyKey = `turn-${runId}-1`;
      const saved = await mobile.json(`/api/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          speaker: 'bottom',
          originalText: 'Hello',
          translatedText: checked.body.translatedText,
          sourceLang: 'EN-US',
          targetLang: 'KO',
          checkToken: checked.body.checkToken,
          idempotencyKey,
        }),
      });
      assert.equal(saved.status, 201);

      // Retrying with the same idempotencyKey returns HTTP 200 and the same message id,
      // even if the checkToken has since expired or is no longer valid.
      const retried = await mobile.json(
        `/api/conversations/${convId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            speaker: 'bottom',
            originalText: 'Hello',
            translatedText: checked.body.translatedText,
            sourceLang: 'EN-US',
            targetLang: 'KO',
            checkToken: 'expired-or-invalid-token',
            idempotencyKey,
          }),
        },
      );
      assert.equal(retried.status, 200);
      assert.equal(retried.body.id, saved.body.id);

      const conv = await mobile.json(`/api/conversations/${convId}`);
      assert.equal(conv.status, 200);
      assert.equal(conv.body.messages.length, 1);
    } finally {
      globalThis.fetch = realFetch;
      if (prevKey === undefined) delete process.env['DEEPL_API_KEY'];
      else process.env['DEEPL_API_KEY'] = prevKey;
    }
  });
});
