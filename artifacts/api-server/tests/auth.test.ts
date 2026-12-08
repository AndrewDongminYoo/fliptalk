import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq, inArray } from 'drizzle-orm';
import { FakeGoogle } from './fake-google';

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
process.env['AUTH_LOGIN_STARTS_PER_10_MIN'] = '1000';

const google = new FakeGoogle();
let origin = '';
let server: Server;
let app: typeof import('../src/app').default;
let dbm: typeof import('@workspace/db');
let googleLib: typeof import('../src/lib/google');
const createdUsers = new Set<number>();
const createdConvs = new Set<number>();
const runId = Math.random().toString(36).slice(2);

async function populateConversations(ids: number[]) {
  await dbm.db.insert(dbm.messagesTable).values(
    ids.map((conversationId) => ({
      conversationId,
      speaker: 'bottom' as const,
      originalText: 'hello',
      translatedText: '안녕',
      sourceLang: 'EN-US',
      targetLang: 'KO',
    })),
  );
}

/** Minimal browser: a cookie jar plus fetch without automatic redirects. */
class Browser {
  jar = new Map<string, string>();
  constructor(public userAgent?: string) {}
  async req(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.userAgent && !headers.has('user-agent'))
      headers.set('user-agent', this.userAgent);
    if (this.jar.size)
      headers.set(
        'cookie',
        [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '),
      );
    if (init.body && !headers.has('content-type'))
      headers.set('content-type', 'application/json');
    const res = await fetch(`${origin}${path}`, {
      ...init,
      headers,
      redirect: 'manual',
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (!value || /expires=Thu, 01 Jan 1970/i.test(c)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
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
  post(path: string, body: unknown) {
    return this.json(path, { method: 'POST', body: JSON.stringify(body) });
  }
  /** Same-origin browser fetch: declares this app's Origin. */
  send(method: string, path: string, body: unknown, from = origin) {
    return this.json(path, {
      method,
      headers: { origin: from },
      body: JSON.stringify(body),
    });
  }
  session() {
    return this.json('/api/auth/session');
  }
  async createConversation(): Promise<number> {
    const r = await this.post('/api/conversations', {
      topLang: 'EN-US',
      bottomLang: 'KO',
    });
    assert.equal(r.status, 201);
    createdConvs.add(r.body.id);
    return r.body.id;
  }
  /** Runs start → (fake) consent → callback; returns the final callback response. */
  async signIn(
    opts: Parameters<FakeGoogle['issueCode']>[1] = {},
    returnTo = '/history',
  ) {
    const start = await this.req(
      `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`,
    );
    assert.equal(start.status, 303);
    const authorizeUrl = start.headers.get('location')!;
    const { code, state } = google.issueCode(authorizeUrl, opts);
    const callbackPath = `/api/auth/google/callback?code=${code}&state=${encodeURIComponent(state)}`;
    const res = await this.req(callbackPath);
    const s = await this.session();
    if (s.body.user) createdUsers.add(s.body.user.id);
    return { res, authorizeUrl, callbackPath, code, state };
  }
}

before(async () => {
  await google.start();
  process.env['GOOGLE_CLIENT_ID'] = google.clientId;
  process.env['GOOGLE_CLIENT_SECRET'] = google.clientSecret;
  process.env['GOOGLE_ISSUER_URL'] = google.issuer;
  dbm = await import('@workspace/db');
  googleLib = await import('../src/lib/google');
  app = (await import('../src/app')).default;
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env['AUTH_PUBLIC_ORIGIN'] = origin;
});

after(async () => {
  const { db, usersTable, conversationsTable } = dbm;
  if (createdConvs.size)
    await db
      .delete(conversationsTable)
      .where(inArray(conversationsTable.id, [...createdConvs]));
  if (createdUsers.size)
    await db
      .delete(usersTable)
      .where(inArray(usersTable.id, [...createdUsers]));
  await new Promise((r) => server.close(r));
  await google.stop();
  await dbm.pool.end();
});

describe('Google sign-in', () => {
  test('authorization request uses PKCE, nonce, state, basic scopes and the fixed callback', async () => {
    const b = new Browser();
    const res = await b.req('/api/auth/google/start?returnTo=/history/12');
    assert.equal(res.status, 303);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    const u = new URL(res.headers.get('location')!);
    assert.equal(u.origin + u.pathname, `${google.issuer}/o/oauth2/v2/auth`);
    assert.equal(
      u.searchParams.get('redirect_uri'),
      `${origin}/api/auth/google/callback`,
    );
    assert.equal(u.searchParams.get('scope'), 'openid email profile');
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(u.searchParams.get('code_challenge'));
    assert.ok(u.searchParams.get('nonce'));
    assert.ok(u.searchParams.get('state'));
    assert.equal(u.searchParams.get('access_type'), null);
    const setCookie = res.headers.getSetCookie().join('\n');
    assert.match(setCookie, /ft_oauth=.*HttpOnly/);
    assert.match(setCookie, /ft_oauth=.*Secure/);
    assert.match(setCookie, /ft_oauth=.*SameSite=Lax/);
    // Nothing secret leaks into the authorize URL.
    assert.doesNotMatch(u.href, /client_secret|code_verifier/);
  });

  test('successful sign-in rotates in a secure, expiring, HttpOnly session cookie and returns to an allowlisted path', async () => {
    const b = new Browser();
    b.jar.set('__Host-ft_auth', 'forged-token-value');
    const { res } = await b.signIn({ sub: `sub-ok-${runId}` }, '/history/12');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/history/12?auth=signed_in');
    const cookie = res.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-ft_auth='))!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Expires=/);
    assert.notEqual(b.jar.get('__Host-ft_auth'), 'forged-token-value');
    const s = await b.session();
    assert.equal(s.body.authenticated, true);
    assert.equal(s.body.user.email, 'tester@example.com');
    assert.ok(s.body.csrfToken);
    assert.equal(s.res.headers.get('cache-control'), 'private, no-store');
    // Only a hash of the token is stored.
    const rows = await dbm.db
      .select()
      .from(dbm.authSessionsTable)
      .where(eq(dbm.authSessionsTable.userId, s.body.user.id));
    assert.ok(rows.length >= 1);
    for (const r of rows)
      assert.notEqual(r.tokenHash, b.jar.get('__Host-ft_auth'));
  });

  test('untrusted returnTo values fall back to /account', async () => {
    for (const bad of [
      'https://evil.example/',
      '//evil.example',
      '/\\evil',
      '/history/1/../../x',
      'javascript:alert(1)',
    ]) {
      const b = new Browser();
      const { res } = await b.signIn({ sub: `sub-rt-${runId}` }, bad);
      assert.equal(res.headers.get('location'), '/account?auth=signed_in', bad);
    }
  });

  test('a replayed callback cannot establish a second session', async () => {
    const b = new Browser();
    const { callbackPath, res } = await b.signIn({
      sub: `sub-replay-${runId}`,
    });
    assert.equal(res.status, 303);
    const attacker = new Browser();
    attacker.jar.set('ft_oauth', b.jar.get('ft_oauth') ?? 'x');
    const replay = await attacker.req(callbackPath);
    assert.equal(replay.headers.get('location'), '/account?auth_error=invalid');
    assert.equal(attacker.jar.has('__Host-ft_auth'), false);
  });

  test('callbacks from another browser, with forged state, or after expiry are rejected', async () => {
    // Different browser (no binding cookie).
    const a = new Browser();
    const start = await a.req('/api/auth/google/start');
    const { code, state } = google.issueCode(start.headers.get('location')!);
    const other = new Browser();
    const r1 = await other.req(
      `/api/auth/google/callback?code=${code}&state=${state}`,
    );
    assert.equal(r1.headers.get('location'), '/account?auth_error=invalid');
    assert.equal(other.jar.has('__Host-ft_auth'), false);
    // The attempt was consumed, so the legitimate browser can't use it either.
    const r1b = await a.req(
      `/api/auth/google/callback?code=${code}&state=${state}`,
    );
    assert.equal(r1b.headers.get('location'), '/account?auth_error=invalid');

    // Forged state.
    const b = new Browser();
    const s2 = await b.req('/api/auth/google/start');
    const c2 = google.issueCode(s2.headers.get('location')!);
    const r2 = await b.req(
      `/api/auth/google/callback?code=${c2.code}&state=forged`,
    );
    assert.equal(r2.headers.get('location'), '/account?auth_error=invalid');
    // Missing state entirely.
    const r2b = await b.req(`/api/auth/google/callback?code=${c2.code}`);
    assert.equal(r2b.headers.get('location'), '/account?auth_error=invalid');

    // Expired attempt.
    const c = new Browser();
    const s3 = await c.req('/api/auth/google/start');
    const c3 = google.issueCode(s3.headers.get('location')!);
    await dbm.db
      .update(dbm.authLoginAttemptsTable)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(
        eq(
          dbm.authLoginAttemptsTable.stateHash,
          (await import('../src/lib/authSessions')).sha256(c3.state),
        ),
      );
    const r3 = await c.req(
      `/api/auth/google/callback?code=${c3.code}&state=${c3.state}`,
    );
    assert.equal(r3.headers.get('location'), '/account?auth_error=invalid');
    assert.equal(c.jar.has('__Host-ft_auth'), false);
  });

  for (const [name, overrides] of [
    ['wrong nonce', { nonce: 'not-the-nonce' }],
    ['wrong audience', { aud: 'someone-else.apps.googleusercontent.com' }],
    ['wrong issuer', { iss: 'https://evil.example' }],
    ['expired ID token', { expSecondsFromNow: -600 }],
  ] as const) {
    test(`ID token with ${name} is rejected`, async () => {
      const b = new Browser();
      const { res } = await b.signIn(overrides);
      assert.equal(res.headers.get('location'), '/account?auth_error=invalid');
      assert.equal(b.jar.has('__Host-ft_auth'), false);
      assert.equal((await b.session()).body.authenticated, false);
    });
  }

  test('a forged authorization code (PKCE/code mismatch) is rejected', async () => {
    const b = new Browser();
    const start = await b.req('/api/auth/google/start');
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    )!;
    const r = await b.req(
      `/api/auth/google/callback?code=made-up&state=${state}`,
    );
    assert.equal(r.headers.get('location'), '/account?auth_error=invalid');
    assert.equal(b.jar.has('__Host-ft_auth'), false);
  });

  test('Google cancellation returns a recoverable error', async () => {
    const b = new Browser();
    const start = await b.req('/api/auth/google/start');
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    )!;
    const r = await b.req(
      `/api/auth/google/callback?error=access_denied&state=${state}`,
    );
    assert.equal(r.headers.get('location'), '/account?auth_error=cancelled');
    const r2 = await b.req(`/api/auth/google/callback?error=server_error`);
    assert.equal(r2.headers.get('location'), '/account?auth_error=provider');
  });

  test('provider outages and missing configuration fail clearly without affecting guests', async () => {
    const saved = process.env['GOOGLE_ISSUER_URL'];
    process.env['GOOGLE_ISSUER_URL'] = 'http://127.0.0.1:9/';
    googleLib.resetGoogleConfig();
    const b = new Browser();
    const r = await b.req('/api/auth/google/start');
    assert.equal(r.headers.get('location'), '/account?auth_error=provider');
    process.env['GOOGLE_ISSUER_URL'] = saved;
    googleLib.resetGoogleConfig();

    const savedId = process.env['GOOGLE_CLIENT_ID'];
    delete process.env['GOOGLE_CLIENT_ID'];
    try {
      const s = await b.session();
      assert.equal(s.body.googleConfigured, false);
      const r2 = await b.req('/api/auth/google/start');
      assert.equal(
        r2.headers.get('location'),
        '/account?auth_error=unconfigured',
      );
      // Guest use keeps working.
      await b.createConversation();
      assert.equal((await b.json('/api/conversations')).status, 200);
    } finally {
      process.env['GOOGLE_CLIENT_ID'] = savedId;
    }
  });

  test('sign-in survives a provider-config reset between start and callback (state is persisted, not in memory)', async () => {
    const b = new Browser();
    const start = await b.req('/api/auth/google/start');
    googleLib.resetGoogleConfig();
    const { code, state } = google.issueCode(start.headers.get('location')!, {
      sub: `sub-restart-${runId}`,
    });
    const r = await b.req(
      `/api/auth/google/callback?code=${code}&state=${state}`,
    );
    assert.equal(r.headers.get('location'), '/account?auth=signed_in');
    const s = await b.session();
    createdUsers.add(s.body.user.id);
    assert.equal(s.body.authenticated, true);
  });
});

describe('sessions', () => {
  test('sessions persist across server instances because they are database-backed', async () => {
    const b = new Browser();
    await b.signIn({ sub: `sub-persist-${runId}` });
    const second = app.listen(0, '127.0.0.1');
    await new Promise((r) => second.once('listening', r));
    const port = (second.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/session`, {
      headers: { cookie: `__Host-ft_auth=${b.jar.get('__Host-ft_auth')}` },
    });
    const body = (await res.json()) as { authenticated: boolean };
    assert.equal(body.authenticated, true);
    await new Promise((r) => second.close(r));
  });

  test('logout requires the session CSRF token, revokes the session and clears the cookie', async () => {
    const b = new Browser();
    await b.signIn({ sub: `sub-logout-${runId}` });
    const token = b.jar.get('__Host-ft_auth')!;
    const s = await b.session();
    assert.equal((await b.post('/api/auth/logout', {})).status, 403);
    assert.equal(
      (await b.post('/api/auth/logout', { csrfToken: 'nope' })).status,
      403,
    );
    // Another account's token does not work either.
    const other = new Browser();
    await other.signIn({ sub: `sub-logout-other-${runId}` });
    const otherCsrf = (await other.session()).body.csrfToken;
    assert.equal(
      (await b.post('/api/auth/logout', { csrfToken: otherCsrf })).status,
      403,
    );
    // Foreign Origin is rejected before reaching the handler.
    const cross = await b.json('/api/auth/logout', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
      body: JSON.stringify({ csrfToken: s.body.csrfToken }),
    });
    assert.equal(cross.status, 403);
    assert.equal((await b.session()).body.authenticated, true);

    const ok = await b.post('/api/auth/logout', {
      csrfToken: s.body.csrfToken,
    });
    assert.equal(ok.status, 204);
    assert.equal(b.jar.has('__Host-ft_auth'), false);
    // The old token is dead even if replayed.
    const stale = new Browser();
    stale.jar.set('__Host-ft_auth', token);
    const ss = await stale.session();
    assert.equal(ss.body.authenticated, false);
    assert.equal(ss.body.expired, true);
  });

  test('expired, revoked and forged sessions get 401 on account data but guests still translate-able', async () => {
    const b = new Browser();
    await b.signIn({ sub: `sub-expire-${runId}` });
    const s = await b.session();
    await dbm.db
      .update(dbm.authSessionsTable)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(dbm.authSessionsTable.userId, s.body.user.id));
    const list = await b.json('/api/conversations');
    assert.equal(list.status, 401);
    assert.equal(list.body.code, 'session_expired');
    for (const [method, path] of [
      ['GET', '/api/conversations/stats'],
      ['POST', '/api/conversations'],
      ['GET', '/api/conversations/1'],
      ['DELETE', '/api/conversations/1'],
    ]) {
      const r = await b.json(path, {
        method,
        body:
          method === 'POST' ? '{"topLang":"KO","bottomLang":"JA"}' : undefined,
      });
      assert.equal(r.status, 401, `${method} ${path}`);
    }
    // The public translator does not depend on account state.
    assert.equal((await b.json('/api/translation/languages')).status, 200);
    const after = await b.session();
    assert.equal(after.body.expired, true);
    assert.equal(after.body.authenticated, false);
    assert.equal(b.jar.has('__Host-ft_auth'), false);
    assert.equal((await b.json('/api/conversations')).status, 200);

    const forged = new Browser();
    forged.jar.set('__Host-ft_auth', 'x'.repeat(43));
    assert.equal((await forged.json('/api/conversations')).status, 401);
  });

  test('signing in again on the same browser revokes the previous session', async () => {
    const b = new Browser();
    await b.signIn({ sub: `sub-rot-a-${runId}` });
    const first = b.jar.get('__Host-ft_auth')!;
    await b.signIn({ sub: `sub-rot-b-${runId}` });
    assert.notEqual(b.jar.get('__Host-ft_auth'), first);
    const stale = new Browser();
    stale.jar.set('__Host-ft_auth', first);
    assert.equal((await stale.session()).body.authenticated, false);
  });
});

describe('sign out everywhere and account deletion', () => {
  test('logout-all needs same Origin and CSRF, revokes every device and keeps conversations', async () => {
    const sub = `sub-all-${runId}`;
    const phone = new Browser();
    const laptop = new Browser();
    await phone.signIn({ sub });
    await laptop.signIn({ sub });
    const conv = await laptop.createConversation();
    const csrf = (await phone.session()).body.csrfToken;

    // Missing / foreign Origin and bad CSRF are all refused.
    assert.equal(
      (await phone.post('/api/auth/logout-all', { csrfToken: csrf })).status,
      403,
    );
    assert.equal(
      (
        await phone.send(
          'POST',
          '/api/auth/logout-all',
          { csrfToken: csrf },
          'https://evil.example',
        )
      ).status,
      403,
    );
    assert.equal(
      (await phone.send('POST', '/api/auth/logout-all', { csrfToken: 'x' }))
        .status,
      403,
    );
    assert.equal((await laptop.session()).body.authenticated, true);

    const ok = await phone.send('POST', '/api/auth/logout-all', {
      csrfToken: csrf,
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.revoked >= 2);
    assert.equal(phone.jar.has('__Host-ft_auth'), false);

    // The other device is reset to guest on its next request.
    assert.equal((await laptop.json('/api/conversations')).status, 401);
    const ls = await laptop.session();
    assert.equal(ls.body.authenticated, false);
    assert.equal(ls.body.expired, true);

    // Data is untouched; signing in again shows it.
    await laptop.signIn({ sub });
    assert.equal((await laptop.json(`/api/conversations/${conv}`)).status, 200);

    const guest = new Browser();
    assert.equal(
      (await guest.send('POST', '/api/auth/logout-all', { csrfToken: 'x' }))
        .status,
      401,
    );
  });

  test('device list shows active sessions and revokes just one other device', async () => {
    const sub = `sub-dev-${runId}`;
    const laptop = new Browser(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    );
    const phone = new Browser(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
    );
    const tablet = new Browser(
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    );
    await laptop.signIn({ sub });
    await phone.signIn({ sub });
    await tablet.signIn({ sub });
    const conv = await phone.createConversation();

    const guest = new Browser();
    assert.equal((await guest.json('/api/auth/sessions')).status, 401);

    const list = await laptop.json('/api/auth/sessions');
    assert.equal(list.status, 200);
    assert.match(list.res.headers.get('cache-control') ?? '', /no-store/);
    const sessions = list.body.sessions as any[];
    assert.equal(sessions.length, 3);
    const current = sessions.filter((s) => s.current);
    assert.equal(current.length, 1);
    assert.deepEqual([current[0].browser, current[0].os], ['Safari', 'Mac']);
    const phoneRow = sessions.find((s) => s.os === 'Android');
    assert.equal(phoneRow.browser, 'Chrome');
    assert.equal(phoneRow.current, false);
    assert.ok(sessions.find((s) => s.os === 'iPad'));
    for (const s of sessions) {
      assert.ok(!Number.isNaN(Date.parse(s.createdAt)));
      assert.equal('userAgent' in s || 'tokenHash' in s, false);
    }

    const csrf = (await laptop.session()).body.csrfToken;
    const path = `/api/auth/sessions/${phoneRow.id}`;
    // Missing / foreign Origin and bad CSRF are refused.
    assert.equal(
      (
        await laptop.json(path, {
          method: 'DELETE',
          body: JSON.stringify({ csrfToken: csrf }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await laptop.send(
          'DELETE',
          path,
          { csrfToken: csrf },
          'https://evil.example',
        )
      ).status,
      403,
    );
    assert.equal(
      (await laptop.send('DELETE', path, { csrfToken: 'x' })).status,
      403,
    );
    // The current session is ended via logout, not here.
    assert.equal(
      (
        await laptop.send('DELETE', `/api/auth/sessions/${current[0].id}`, {
          csrfToken: csrf,
        })
      ).status,
      400,
    );
    // Another account cannot revoke this account's sessions.
    const stranger = new Browser();
    await stranger.signIn({ sub: `sub-dev-other-${runId}` });
    const sCsrf = (await stranger.session()).body.csrfToken;
    assert.equal(
      (await stranger.send('DELETE', path, { csrfToken: sCsrf })).status,
      404,
    );
    assert.equal((await phone.session()).body.authenticated, true);

    const ok = await laptop.send('DELETE', path, { csrfToken: csrf });
    assert.equal(ok.status, 204);
    // Revoking again: already gone.
    assert.equal(
      (await laptop.send('DELETE', path, { csrfToken: csrf })).status,
      404,
    );

    // The revoked phone resets to guest on its next request.
    assert.equal((await phone.json('/api/conversations')).status, 401);
    const ps = await phone.session();
    assert.equal(ps.body.authenticated, false);
    assert.equal(ps.body.expired, true);
    // Other devices are unaffected.
    assert.equal((await laptop.session()).body.authenticated, true);
    assert.equal((await tablet.session()).body.authenticated, true);
    const after = (await laptop.json('/api/auth/sessions')).body
      .sessions as any[];
    assert.equal(after.length, 2);
    assert.equal(
      after.some((s) => s.id === phoneRow.id),
      false,
    );
    // Data is untouched.
    assert.equal((await laptop.json(`/api/conversations/${conv}`)).status, 200);
  });

  test('account deletion requires Origin, CSRF and confirmation, then removes user, sessions and conversations', async () => {
    const sub = `sub-del-${runId}`;
    const a = new Browser();
    const other = new Browser();
    await a.signIn({ sub });
    await other.signIn({ sub });
    const userId = (await a.session()).body.user.id as number;
    const conv = await a.createConversation();
    await dbm.db.insert(dbm.messagesTable).values({
      conversationId: conv,
      speaker: 'top',
      originalText: 'hello',
      translatedText: '안녕',
      sourceLang: 'EN',
      targetLang: 'KO',
    });
    // An unrelated account must be unaffected.
    const bystander = new Browser();
    await bystander.signIn({ sub: `sub-del-bystander-${runId}` });
    const keep = await bystander.createConversation();

    const csrf = (await a.session()).body.csrfToken;
    const del = (body: unknown, from?: string) =>
      a.send('DELETE', '/api/auth/account', body, from);
    assert.equal(
      (
        await a.json('/api/auth/account', {
          method: 'DELETE',
          body: JSON.stringify({ csrfToken: csrf, confirm: true }),
        })
      ).status,
      403,
    );
    assert.equal(
      (await del({ csrfToken: csrf, confirm: true }, 'https://evil.example'))
        .status,
      403,
    );
    assert.equal((await del({ csrfToken: 'x', confirm: true })).status, 403);
    const noConfirm = await del({ csrfToken: csrf, confirm: false });
    assert.equal(noConfirm.status, 400);
    assert.equal(noConfirm.body.code, 'confirmation_required');
    assert.equal((await a.session()).body.authenticated, true);

    const ok = await del({ csrfToken: csrf, confirm: true });
    assert.equal(ok.status, 204);
    assert.equal(a.jar.has('__Host-ft_auth'), false);

    const {
      db,
      usersTable,
      authSessionsTable,
      conversationsTable,
      messagesTable,
    } = dbm;
    assert.equal(
      (await db.select().from(usersTable).where(eq(usersTable.id, userId)))
        .length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(authSessionsTable)
          .where(eq(authSessionsTable.userId, userId))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(conversationsTable)
          .where(eq(conversationsTable.id, conv))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(messagesTable)
          .where(eq(messagesTable.conversationId, conv))
      ).length,
      0,
    );
    // Other device resets to guest; the bystander keeps everything.
    assert.equal((await other.json('/api/conversations')).status, 401);
    assert.equal((await other.session()).body.authenticated, false);
    assert.equal(
      (await bystander.json(`/api/conversations/${keep}`)).status,
      200,
    );
  });
});

describe('ownership', () => {
  test('every conversation operation is isolated between accounts and guests', async () => {
    const alice = new Browser();
    await alice.signIn({ sub: `sub-alice-${runId}` });
    const bob = new Browser();
    await bob.signIn({ sub: `sub-bob-${runId}` });
    const guest = new Browser();
    await guest.createConversation();
    const id = await alice.createConversation();
    assert.equal(
      alice.jar.has('ft_sid'),
      false,
      'account creation must not mint a guest cookie',
    );
    assert.equal(
      (
        await alice.post(`/api/conversations/${id}/messages`, {
          speaker: 'top',
          originalText: 'secret',
          translatedText: '비밀',
          sourceLang: 'EN-US',
          targetLang: 'KO',
        })
      ).status,
      201,
    );

    const unknown = await bob.json('/api/conversations/2147483000');
    for (const intruder of [bob, guest, new Browser()]) {
      const get = await intruder.json(`/api/conversations/${id}`);
      assert.equal(get.status, 404);
      assert.deepEqual(
        get.body,
        unknown.body,
        'foreign and unknown ids are indistinguishable',
      );
      assert.equal(
        (
          await intruder.json(`/api/conversations/${id}`, {
            method: 'PATCH',
            body: '{"title":"x"}',
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await intruder.post(`/api/conversations/${id}/messages`, {
            speaker: 'top',
            originalText: 'x',
            translatedText: 'y',
            sourceLang: 'EN-US',
            targetLang: 'KO',
          })
        ).status,
        404,
      );
      assert.equal(
        (await intruder.json(`/api/conversations/${id}`, { method: 'DELETE' }))
          .status,
        404,
      );
      const list = await intruder.json('/api/conversations');
      assert.ok(!list.body.some((c: { id: number }) => c.id === id));
      assert.doesNotMatch(JSON.stringify(list.body), /secret/);
    }
    const detail = await alice.json(`/api/conversations/${id}`);
    assert.equal(detail.body.messages.length, 1);
    assert.equal(detail.body.ownerId, undefined);
    assert.equal(detail.body.userId, undefined);
    const stats = await alice.json('/api/conversations/stats');
    assert.equal(stats.body.totalConversations, 1);
    // Another device signed into the same account sees the same history.
    const aliceTablet = new Browser();
    await aliceTablet.signIn({ sub: `sub-alice-${runId}` });
    const list = await aliceTablet.json('/api/conversations');
    assert.deepEqual(
      list.body.map((c: { id: number }) => c.id),
      [id],
    );
  });

  test('after logout the same browser is a guest that cannot see account data', async () => {
    const b = new Browser();
    const guestConv = await b.createConversation();
    await populateConversations([guestConv]);
    await b.signIn({ sub: `sub-shared-${runId}` });
    const accountConv = await b.createConversation();
    await populateConversations([accountConv]);
    const accountList = await b.json('/api/conversations');
    assert.deepEqual(
      accountList.body.map((c: { id: number }) => c.id),
      [accountConv],
    );
    const csrf = (await b.session()).body.csrfToken;
    await b.post('/api/auth/logout', { csrfToken: csrf });
    const guestList = await b.json('/api/conversations');
    assert.deepEqual(
      guestList.body.map((c: { id: number }) => c.id),
      [guestConv],
    );
    assert.equal(
      (await b.json(`/api/conversations/${accountConv}`)).status,
      404,
    );
  });

  test('the session lookup returns the remembered conversation only to its current owner', async () => {
    const at = (b: Browser, id: number | string) =>
      b.json(`/api/auth/session?conversationId=${id}`);
    const b = new Browser();
    // Not requested: no field at all.
    assert.equal('conversation' in (await b.session()).body, false);
    const guestConv = await b.createConversation();
    await b.post(`/api/conversations/${guestConv}/messages`, {
      speaker: 'top',
      originalText: 'hello',
      translatedText: '안녕하세요',
      sourceLang: 'EN-US',
      targetLang: 'KO',
    });
    const asGuest = await at(b, guestConv);
    assert.equal(asGuest.status, 200);
    assert.equal(asGuest.body.user, null);
    assert.equal(asGuest.body.conversation.id, guestConv);
    assert.deepEqual(
      asGuest.body.conversation.messages.map(
        (m: { originalText: string }) => m.originalText,
      ),
      ['hello'],
    );
    // Malformed ids are ignored, unknown ones are null; the lookup still works.
    for (const bad of ['abc', '0', '-3']) {
      const r = await at(b, bad);
      assert.equal(r.status, 200, bad);
      assert.equal(r.body.conversation ?? null, null, bad);
    }
    assert.equal((await at(b, 2_000_000_000)).body.conversation, null);
    // Another guest and a cookie-less visitor own nothing.
    assert.equal((await at(new Browser(), guestConv)).body.conversation, null);
    const other = new Browser();
    await other.createConversation();
    assert.equal((await at(other, guestConv)).body.conversation, null);

    // Signed in, the same browser's guest conversation is not the account's.
    await b.signIn({ sub: `sub-session-conv-${runId}` });
    const signedIn = await at(b, guestConv);
    assert.ok(signedIn.body.user);
    assert.equal(signedIn.body.conversation, null);
    const accountConv = await b.createConversation();
    assert.equal((await at(b, accountConv)).body.conversation.id, accountConv);

    // An expired account cookie never falls back to the guest's data.
    await dbm.db
      .update(dbm.authSessionsTable)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(dbm.authSessionsTable.userId, signedIn.body.user.id));
    const expired = await at(b, guestConv);
    assert.equal(expired.body.expired, true);
    assert.equal(expired.body.user, null);
    assert.equal(expired.body.conversation, null);
    // Afterwards the browser is a guest again and gets its own conversation.
    assert.equal((await at(b, guestConv)).body.conversation.id, guestConv);
    assert.equal((await at(b, accountConv)).body.conversation, null);
  });

  test('starting a session creates the first conversation under the identity it reports', async () => {
    const pair = { topLang: 'EN-GB', bottomLang: 'JA' };
    const start = async (b: Browser) => {
      const r = await b.post('/api/auth/session', pair);
      assert.equal(r.status, 200);
      if (r.body.conversation) createdConvs.add(r.body.conversation.id);
      return r;
    };

    // A cookie-less visitor becomes a guest that owns the new conversation.
    const b = new Browser();
    const first = await start(b);
    assert.equal(first.body.user, null);
    assert.equal(first.body.conversation.topLang, pair.topLang);
    assert.equal(first.body.conversation.bottomLang, pair.bottomLang);
    assert.deepEqual(first.body.conversation.messages, []);
    assert.ok(b.jar.has('ft_sid'), 'guest cookie issued');
    const guestConv = first.body.conversation.id;
    assert.equal((await b.json(`/api/conversations/${guestConv}`)).status, 200);
    assert.equal(
      (await new Browser().json(`/api/conversations/${guestConv}`)).status,
      404,
    );
    // An existing guest keeps its cookie and owns both conversations.
    const cookie = b.jar.get('ft_sid');
    const second = await start(b);
    assert.equal(b.jar.get('ft_sid'), cookie);
    const list = await b.json('/api/conversations');
    const ids = list.body.map((c: { id: number }) => c.id);
    assert.deepEqual(ids, [], 'empty conversations are not history');
    assert.equal(
      (await b.json(`/api/conversations/${second.body.conversation.id}`))
        .status,
      200,
    );

    // Invalid input creates nothing.
    const bad = new Browser();
    assert.equal(
      (await bad.post('/api/auth/session', { topLang: 'KO' })).status,
      400,
    );
    assert.equal(bad.jar.has('ft_sid'), false);

    // Signed in, it belongs to the account, not to this browser's guest.
    await b.signIn({ sub: `sub-session-start-${runId}` });
    const signedIn = await start(b);
    assert.ok(signedIn.body.user);
    const accountConv = signedIn.body.conversation.id;
    const [row] = await dbm.db
      .select()
      .from(dbm.conversationsTable)
      .where(eq(dbm.conversationsTable.id, accountConv));
    assert.equal(row!.userId, signedIn.body.user.id);
    assert.equal(row!.ownerId, null);
    assert.equal(row!.topLang, pair.topLang);
    assert.equal(row!.bottomLang, pair.bottomLang);

    // An expired account cookie creates nothing and never falls back to guest.
    await dbm.db
      .update(dbm.authSessionsTable)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(dbm.authSessionsTable.userId, signedIn.body.user.id));
    const expired = await start(b);
    assert.equal(expired.body.expired, true);
    assert.equal(expired.body.user, null);
    assert.equal(expired.body.conversation, null);
    assert.equal(b.jar.has('__Host-ft_auth'), false);
  });

  test('stored language pairs use supported codes or fall back to the whole default pair', async () => {
    const { LANGUAGES } = await import('../src/lib/translator');
    const b = new Browser();
    for (const pair of [
      ...LANGUAGES.map(({ code }) => ({ topLang: code, bottomLang: code })),
      { topLang: 'removed-language', bottomLang: 'JA' },
      { topLang: 'FR', bottomLang: 'unknown' },
      { topLang: '', bottomLang: '' },
      { topLang: 'en-us', bottomLang: 'ko' },
      { topLang: 'EN', bottomLang: 'KO' },
    ]) {
      const r = await b.post('/api/auth/session', pair);
      assert.equal(r.status, 200);
      const c = r.body.conversation;
      createdConvs.add(c.id);
      const supported = (code: string) =>
        LANGUAGES.some((l) => l.code === code);
      const expected =
        supported(pair.topLang) && supported(pair.bottomLang)
          ? pair
          : { topLang: 'EN-US', bottomLang: 'KO' };
      assert.deepEqual(
        { topLang: c.topLang, bottomLang: c.bottomLang },
        expected,
      );
      assert.deepEqual(c.messages, []);
      const saved = await b.json(`/api/conversations/${c.id}`);
      assert.equal(saved.status, 200);
      assert.equal(saved.body.topLang, expected.topLang);
      assert.equal(saved.body.bottomLang, expected.bottomLang);
    }
  });
});

describe('guest history import', () => {
  test("imports only this browser's guest rows, only with consent and CSRF, and is retry-safe", async () => {
    const { db, conversationsTable } = dbm;
    const b = new Browser();
    const g1 = await b.createConversation();
    const g2 = await b.createConversation();
    await populateConversations([g1, g2]);
    const otherGuest = new Browser();
    const foreign = await otherGuest.createConversation();
    const [legacy] = await db
      .insert(conversationsTable)
      .values({ topLang: 'KO', bottomLang: 'JA' })
      .returning();
    createdConvs.add(legacy!.id);

    // Not signed in.
    assert.equal(
      (
        await b.post('/api/auth/import-guest-history', {
          csrfToken: 'x',
          consent: true,
        })
      ).status,
      401,
    );

    await b.signIn({ sub: `sub-import-${runId}` });
    const s = await b.session();
    assert.equal(s.body.guestConversationCount, 2);
    // Visiting / signing in imported nothing.
    assert.equal((await b.json('/api/conversations')).body.length, 0);

    assert.equal(
      (await b.post('/api/auth/import-guest-history', { consent: true }))
        .status,
      403,
    );
    assert.equal(
      (
        await b.post('/api/auth/import-guest-history', {
          csrfToken: 'bad',
          consent: true,
        })
      ).status,
      403,
    );
    const noConsent = await b.post('/api/auth/import-guest-history', {
      csrfToken: s.body.csrfToken,
      consent: false,
    });
    assert.equal(noConsent.status, 400);
    assert.equal(noConsent.body.code, 'consent_required');

    const [r1, r2] = await Promise.all([
      b.post('/api/auth/import-guest-history', {
        csrfToken: s.body.csrfToken,
        consent: true,
      }),
      b.post('/api/auth/import-guest-history', {
        csrfToken: s.body.csrfToken,
        consent: true,
      }),
    ]);
    assert.equal(
      r1.body.imported + r2.body.imported,
      2,
      'concurrent retries never double-import',
    );
    const again = await b.post('/api/auth/import-guest-history', {
      csrfToken: s.body.csrfToken,
      consent: true,
    });
    assert.equal(again.body.imported, 0);

    const ids = (await b.json('/api/conversations')).body
      .map((c: { id: number }) => c.id)
      .sort();
    assert.deepEqual(ids, [g1, g2].sort());
    const [legacyNow] = await db
      .select()
      .from(conversationsTable)
      .where(eq(conversationsTable.id, legacy!.id));
    assert.equal(legacyNow!.userId, null, 'NULL-owner rows are never claimed');
    assert.equal(
      (await otherGuest.json(`/api/conversations/${foreign}`)).status,
      200,
    );

    // After logout the guest identity remains but no longer reaches imported rows.
    await b.post('/api/auth/logout', { csrfToken: s.body.csrfToken });
    assert.ok(b.jar.has('ft_sid'));
    assert.equal((await b.json('/api/conversations')).body.length, 0);
    assert.equal((await b.json(`/api/conversations/${g1}`)).status, 404);
  });

  test('a browser without a valid signed guest cookie imports nothing', async () => {
    const b = new Browser();
    await b.signIn({ sub: `sub-import-none-${runId}` });
    b.jar.set('ft_sid', 's%3Aforged.signature');
    const csrf = (await b.session()).body.csrfToken;
    const r = await b.post('/api/auth/import-guest-history', {
      csrfToken: csrf,
      consent: true,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.imported, 0);
  });
});

describe('guest compatibility', () => {
  test('empty history stays hidden until the first save without hiding the active conversation', async () => {
    const b = new Browser();
    const start = await b.post('/api/auth/session', {
      topLang: 'EN-US',
      bottomLang: 'KO',
    });
    const id = start.body.conversation.id;
    createdConvs.add(id);
    await b.json(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'named empty' }),
    });
    for (const path of ['/api/conversations', '/api/conversations?q=named']) {
      assert.deepEqual((await b.json(path)).body, []);
    }
    assert.deepEqual((await b.json('/api/conversations/stats')).body, {
      totalConversations: 0,
      totalMessages: 0,
      topLanguagePairs: [],
    });
    assert.equal((await b.json(`/api/conversations/${id}`)).status, 200);
    assert.equal(
      (await new Browser().json(`/api/conversations/${id}`)).status,
      404,
    );
    const saved = await b.post(`/api/conversations/${id}/messages`, {
      speaker: 'bottom',
      originalText: 'first',
      translatedText: '처음',
      sourceLang: 'KO',
      targetLang: 'EN-US',
    });
    assert.equal(saved.status, 201);
    assert.deepEqual(
      (await b.json('/api/conversations?q=named')).body.map((c: any) => c.id),
      [id],
    );
    assert.deepEqual((await b.json('/api/conversations/stats')).body, {
      totalConversations: 1,
      totalMessages: 1,
      topLanguagePairs: [{ topLang: 'EN-US', bottomLang: 'KO', count: 1 }],
    });
    assert.deepEqual((await new Browser().json('/api/conversations')).body, []);
    assert.equal(
      (await new Browser().json('/api/conversations/stats')).body
        .totalConversations,
      0,
    );
  });

  test('concurrent first-visit requests leave one durable guest owner', async () => {
    const b = new Browser();
    const [, , created] = await Promise.all([
      b.session(),
      b.json('/api/conversations'),
      b.post('/api/conversations', { topLang: 'EN-US', bottomLang: 'KO' }),
    ]);
    createdConvs.add(created.body.id);
    assert.ok(b.jar.has('ft_sid'));
    await populateConversations([created.body.id]);
    const list = await b.json('/api/conversations');
    assert.deepEqual(
      list.body.map((c: { id: number }) => c.id),
      [created.body.id],
    );
    assert.equal(list.res.headers.get('cache-control'), 'private, no-store');
  });
});

describe('stale sign-in record cleanup', () => {
  test('expired and revoked sessions and expired login attempts are deleted; live ones survive', async () => {
    const { db, authSessionsTable, authLoginAttemptsTable } = dbm;
    const { pruneStaleAuthRecords } = await import('../src/lib/authCleanup');
    const b = new Browser();
    await b.signIn({ sub: `sub-cleanup-${runId}` });
    const s = await b.session();
    assert.equal(s.body.authenticated, true);
    const userId: number = s.body.user.id;

    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3_600_000);
    const hashes = {
      expired: `cleanup-expired-${runId}`,
      revoked: `cleanup-revoked-${runId}`,
      live: `cleanup-live-${runId}`,
    };
    await db.insert(authSessionsTable).values([
      { tokenHash: hashes.expired, userId, expiresAt: past },
      { tokenHash: hashes.revoked, userId, expiresAt: future, revokedAt: past },
      { tokenHash: hashes.live, userId, expiresAt: future },
    ]);
    const attempt = (stateHash: string, expiresAt: Date) => ({
      stateHash,
      browserHash: 'x',
      codeVerifier: 'x',
      nonce: 'x',
      returnTo: '/account',
      expiresAt,
    });
    await db
      .insert(authLoginAttemptsTable)
      .values([
        attempt(`cleanup-old-${runId}`, past),
        attempt(`cleanup-new-${runId}`, future),
      ]);

    const removed = await pruneStaleAuthRecords();
    assert.ok(removed.sessions >= 2);
    assert.ok(removed.loginAttempts >= 1);

    const sessions = await db
      .select({ h: authSessionsTable.tokenHash })
      .from(authSessionsTable)
      .where(eq(authSessionsTable.userId, userId));
    const left = sessions.map((r) => r.h);
    assert.ok(left.includes(hashes.live));
    assert.ok(!left.includes(hashes.expired));
    assert.ok(!left.includes(hashes.revoked));
    // The browser's real session is untouched.
    assert.equal(left.length, 2);
    assert.equal((await b.session()).body.authenticated, true);

    const attempts = await db
      .select({ h: authLoginAttemptsTable.stateHash })
      .from(authLoginAttemptsTable)
      .where(
        inArray(authLoginAttemptsTable.stateHash, [
          `cleanup-old-${runId}`,
          `cleanup-new-${runId}`,
        ]),
      );
    assert.deepEqual(
      attempts.map((r) => r.h),
      [`cleanup-new-${runId}`],
    );
    await db
      .delete(authLoginAttemptsTable)
      .where(eq(authLoginAttemptsTable.stateHash, `cleanup-new-${runId}`));
  });

  test('logging out leaves a revoked session that the next cleanup removes', async () => {
    const { db, authSessionsTable } = dbm;
    const { pruneStaleAuthRecords } = await import('../src/lib/authCleanup');
    const b = new Browser();
    await b.signIn({ sub: `sub-cleanup-logout-${runId}` });
    const s = await b.session();
    const userId: number = s.body.user.id;
    assert.equal(
      (await b.post('/api/auth/logout', { csrfToken: s.body.csrfToken }))
        .status,
      204,
    );
    await pruneStaleAuthRecords();
    const rows = await db
      .select()
      .from(authSessionsTable)
      .where(eq(authSessionsTable.userId, userId));
    assert.equal(rows.length, 0);
  });

  test('starting a sign-in opportunistically deletes expired login attempts', async () => {
    const { db, authLoginAttemptsTable } = dbm;
    const stale = `cleanup-start-${runId}`;
    await db.insert(authLoginAttemptsTable).values({
      stateHash: stale,
      browserHash: 'x',
      codeVerifier: 'x',
      nonce: 'x',
      returnTo: '/account',
      expiresAt: new Date(Date.now() - 1000),
    });
    const res = await new Browser().req('/api/auth/google/start');
    assert.equal(res.status, 303);
    const rows = await db
      .select()
      .from(authLoginAttemptsTable)
      .where(eq(authLoginAttemptsTable.stateHash, stale));
    assert.equal(rows.length, 0);
  });
});

describe('list bounds declared in the OpenAPI spec', () => {
  test('a conversation stops accepting messages at the cap with a 409', async () => {
    const { db, messagesTable } = dbm;
    const { MAX_MESSAGES_PER_CONVERSATION } =
      await import('../src/routes/conversations');
    const b = new Browser();
    const id = await b.createConversation();
    const msg = {
      speaker: 'bottom' as const,
      originalText: '안녕',
      translatedText: 'hi',
      sourceLang: 'KO',
      targetLang: 'EN-US',
    };
    await db.insert(messagesTable).values(
      Array.from({ length: MAX_MESSAGES_PER_CONVERSATION - 1 }, () => ({
        conversationId: id,
        ...msg,
      })),
    );
    const last = await b.post(`/api/conversations/${id}/messages`, msg);
    assert.equal(last.status, 201);
    const over = await b.post(`/api/conversations/${id}/messages`, msg);
    assert.equal(over.status, 409);
    assert.equal(over.body.code, 'conversation_full');
    const detail = await b.json(`/api/conversations/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.messages.length, MAX_MESSAGES_PER_CONVERSATION);
  });

  test('message text is accepted at the length limit and rejected with 400 one character over', async () => {
    const { addMessageBodyOriginalTextMax, addMessageBodyTranslatedTextMax } =
      await import('@workspace/api-zod');
    assert.equal(addMessageBodyOriginalTextMax, 5000);
    assert.equal(addMessageBodyTranslatedTextMax, 20000);
    const b = new Browser();
    const id = await b.createConversation();
    const msg = (originalText: string, translatedText: string) => ({
      speaker: 'top' as const,
      originalText,
      translatedText,
      sourceLang: 'KO',
      targetLang: 'EN-US',
    });
    // Hangul is 3 bytes in UTF-8: the largest valid message still fits the
    // 100 KB body limit.
    const atLimit = await b.post(
      `/api/conversations/${id}/messages`,
      msg(
        '가'.repeat(addMessageBodyOriginalTextMax),
        '나'.repeat(addMessageBodyTranslatedTextMax),
      ),
    );
    assert.equal(atLimit.status, 201);
    assert.equal(
      atLimit.body.originalText.length,
      addMessageBodyOriginalTextMax,
    );
    assert.equal(
      atLimit.body.translatedText.length,
      addMessageBodyTranslatedTextMax,
    );
    for (const [name, body] of [
      ['originalText', msg('a'.repeat(addMessageBodyOriginalTextMax + 1), 'b')],
      [
        'translatedText',
        msg('a', 'b'.repeat(addMessageBodyTranslatedTextMax + 1)),
      ],
    ] as const) {
      const over = await b.post(`/api/conversations/${id}/messages`, body);
      assert.equal(over.status, 400, name);
    }
    const detail = await b.json(`/api/conversations/${id}`);
    assert.equal(detail.body.messages.length, 1);
  });

  test('the conversation list returns only the most recently updated ones', async () => {
    const { db, conversationsTable } = dbm;
    const { MAX_LISTED_CONVERSATIONS } =
      await import('../src/routes/conversations');
    const b = new Browser();
    await b.signIn({ sub: `sub-listcap-${runId}` });
    const userId: number = (await b.session()).body.user.id;
    const base = Date.now() - 1_000_000;
    const rows = await db
      .insert(conversationsTable)
      .values(
        Array.from({ length: MAX_LISTED_CONVERSATIONS + 3 }, (_, i) => ({
          userId,
          topLang: 'EN-US',
          bottomLang: 'KO',
          updatedAt: new Date(base + i * 1000),
        })),
      )
      .returning({ id: conversationsTable.id });
    rows.forEach((r) => createdConvs.add(r.id));
    await populateConversations(rows.map((r) => r.id));
    const list = await b.json('/api/conversations');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, MAX_LISTED_CONVERSATIONS);
    // The three oldest are the ones left out.
    const listed = new Set(list.body.map((c: { id: number }) => c.id));
    for (const r of rows.slice(0, 3)) assert.ok(!listed.has(r.id));
    const stats = await b.json('/api/conversations/stats');
    assert.equal(stats.body.totalConversations, MAX_LISTED_CONVERSATIONS + 3);
  });

  test('older conversations are reachable page by page with an updatedAt+id cursor', async () => {
    const { db, conversationsTable } = dbm;
    const { sql } = await import('drizzle-orm');
    const { MAX_LISTED_CONVERSATIONS } =
      await import('../src/routes/conversations');
    const b = new Browser();
    await b.signIn({ sub: `sub-listpage-${runId}` });
    const userId: number = (await b.session()).body.user.id;
    const total = MAX_LISTED_CONVERSATIONS + 7;
    const base = Date.now() - 2_000_000;
    // Groups of three share one millisecond but differ in microseconds, so the
    // cursor (millisecond JSON dates) must not skip or repeat rows at a tie.
    const rows = await db
      .insert(conversationsTable)
      .values(
        Array.from({ length: total }, (_, i) => ({
          userId,
          topLang: 'EN-US',
          bottomLang: 'KO',
          updatedAt: sql`to_timestamp(${(base + Math.floor(i / 3) * 1000) / 1000}) + make_interval(secs => ${(i % 3) * 0.0001})`,
        })),
      )
      .returning({ id: conversationsTable.id });
    rows.forEach((r) => createdConvs.add(r.id));
    await populateConversations(rows.map((r) => r.id));

    // Empty matches straddle all cursor boundaries and exceed a whole page.
    // They must be removed before LIMIT, not filtered from a limited page.
    const empties = await db
      .insert(conversationsTable)
      .values(
        Array.from({ length: total + 2 }, (_, i) => ({
          userId,
          title: 'named empty',
          topLang: 'JA',
          bottomLang: 'FR',
          updatedAt: new Date(base + Math.floor(i / 3) * 1000 + 1),
        })),
      )
      .returning({ id: conversationsTable.id });
    empties.forEach((r) => createdConvs.add(r.id));
    assert.deepEqual((await b.json('/api/conversations?q=named')).body, []);
    const stats = (await b.json('/api/conversations/stats')).body;
    assert.equal(stats.totalConversations, total);
    assert.equal(stats.totalMessages, total);
    assert.deepEqual(stats.topLanguagePairs, [
      { topLang: 'EN-US', bottomLang: 'KO', count: total },
    ]);

    const seen: number[] = [];
    let path = '/api/conversations';
    for (let pages = 0; pages < 5; pages++) {
      const page = await b.json(path);
      assert.equal(page.status, 200);
      assert.ok(page.body.length <= MAX_LISTED_CONVERSATIONS);
      seen.push(...page.body.map((c: { id: number }) => c.id));
      if (page.body.length < MAX_LISTED_CONVERSATIONS) break;
      const last = page.body.at(-1);
      path = `/api/conversations?beforeUpdatedAt=${encodeURIComponent(last.updatedAt)}&beforeId=${last.id}`;
    }
    assert.equal(seen.length, total);
    assert.equal(new Set(seen).size, total, 'no conversation repeats');
    assert.deepEqual(
      new Set(seen),
      new Set(rows.map((r) => r.id)),
      'every conversation is reachable',
    );

    // Another owner using the same cursor sees only their own rows.
    const other = new Browser();
    const otherConv = await other.createConversation();
    await populateConversations([otherConv]);
    const far = `/api/conversations?beforeUpdatedAt=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}&beforeId=2147483000`;
    const otherList = await other.json(far);
    assert.deepEqual(
      otherList.body.map((c: { id: number }) => c.id),
      [otherConv],
    );

    for (const bad of [
      '?beforeId=5',
      '?beforeUpdatedAt=2026-01-01T00:00:00Z',
      '?beforeUpdatedAt=nope&beforeId=5',
      '?beforeUpdatedAt=2026-01-01T00:00:00Z&beforeId=abc',
      '?beforeUpdatedAt=2026-01-01T00:00:00Z&beforeId=1&beforeId=2',
    ])
      assert.equal((await b.json(`/api/conversations${bad}`)).status, 400, bad);
  });

  test('search matches titles and message text, stays owner-scoped and pages with the cursor', async () => {
    const { db, conversationsTable, messagesTable } = dbm;
    const { MAX_LISTED_CONVERSATIONS, MAX_SEARCH_LENGTH } =
      await import('../src/routes/conversations');
    const b = new Browser();
    await b.signIn({ sub: `sub-search-${runId}` });
    const userId: number = (await b.session()).body.user.id;
    const word = `zebra${runId}`;
    const base = Date.now() - 3_000_000;
    const conv = (title: string | null, i: number) => ({
      userId,
      title,
      topLang: 'EN-US',
      bottomLang: 'KO',
      updatedAt: new Date(base + i * 1000),
    });
    const [byTitle, byOriginal, byTranslated, none, wildcard] = await db
      .insert(conversationsTable)
      .values([
        conv(`Trip with ${word.toUpperCase()}`, 0),
        conv(null, 1),
        conv(null, 2),
        conv(null, 3),
        conv(null, 4),
      ])
      .returning({ id: conversationsTable.id });
    for (const r of [byTitle, byOriginal, byTranslated, none, wildcard])
      createdConvs.add(r!.id);
    const msg = (
      conversationId: number,
      originalText: string,
      translatedText: string,
    ) => ({
      conversationId,
      speaker: 'top' as const,
      originalText,
      translatedText,
      sourceLang: 'EN',
      targetLang: 'KO',
    });
    await db
      .insert(messagesTable)
      .values([
        msg(byTitle!.id, 'title-only match', '제목으로 찾기'),
        msg(byOriginal!.id, 'unrelated', '무관'),
        msg(byOriginal!.id, `I saw a ${word}`, '얼룩말을 봤어요'),
        msg(byTranslated!.id, 'hello', `안녕 ${word}`),
        msg(none!.id, 'nothing here', '없음'),
        msg(wildcard!.id, '100%_done', '완료'),
      ]);

    const res = await b.json(
      `/api/conversations?q=${encodeURIComponent(`  ${word}  `)}`,
    );
    assert.equal(res.status, 200);
    const ids = res.body.map((c: { id: number }) => c.id);
    assert.deepEqual(ids, [byTranslated!.id, byOriginal!.id, byTitle!.id]);
    const byId = new Map(res.body.map((c: any) => [c.id, c]));
    assert.equal((byId.get(byTitle!.id) as any).matchedMessage, null);
    assert.equal(
      (byId.get(byOriginal!.id) as any).matchedMessage.originalText,
      `I saw a ${word}`,
    );
    assert.equal(
      (byId.get(byTranslated!.id) as any).matchedMessage.translatedText,
      `안녕 ${word}`,
    );
    // Plain listing does not carry matchedMessage.
    const plain = await b.json('/api/conversations');
    assert.ok(!('matchedMessage' in plain.body[0]));

    // LIKE wildcards are matched literally.
    const pct = await b.json(
      `/api/conversations?q=${encodeURIComponent('0%_d')}`,
    );
    assert.deepEqual(
      pct.body.map((c: { id: number }) => c.id),
      [wildcard!.id],
    );
    const under = await b.json('/api/conversations?q=_');
    assert.deepEqual(
      under.body.map((c: { id: number }) => c.id),
      [wildcard!.id],
    );

    // Blank search is the plain list.
    const blank = await b.json('/api/conversations?q=%20%20');
    assert.deepEqual(blank.body, plain.body);

    // Another owner never sees these rows.
    const other = new Browser();
    await other.createConversation();
    assert.deepEqual(
      (await other.json(`/api/conversations?q=${word}`)).body,
      [],
    );

    // Results page with the same cursor as the list.
    const many = await db
      .insert(conversationsTable)
      .values(
        Array.from({ length: MAX_LISTED_CONVERSATIONS + 2 }, (_, i) =>
          conv(`${word} page`, 10 + i),
        ),
      )
      .returning({ id: conversationsTable.id });
    many.forEach((r) => createdConvs.add(r.id));
    await populateConversations(many.map((r) => r.id));
    const emptyMatches = await db
      .insert(conversationsTable)
      .values(
        Array.from({ length: MAX_LISTED_CONVERSATIONS + 3 }, (_, i) =>
          conv(`${word} page`, 10 + i),
        ),
      )
      .returning({ id: conversationsTable.id });
    emptyMatches.forEach((r) => createdConvs.add(r.id));
    const q = encodeURIComponent(`${word} PAGE`);
    const first = await b.json(`/api/conversations?q=${q}`);
    assert.equal(first.body.length, MAX_LISTED_CONVERSATIONS);
    const last = first.body.at(-1);
    const second = await b.json(
      `/api/conversations?q=${q}&beforeUpdatedAt=${encodeURIComponent(last.updatedAt)}&beforeId=${last.id}`,
    );
    assert.equal(second.body.length, 2);
    assert.deepEqual(
      new Set([...first.body, ...second.body].map((c: { id: number }) => c.id)),
      new Set(many.map((r) => r.id)),
    );

    for (const bad of [`?q=${'a'.repeat(MAX_SEARCH_LENGTH + 1)}`, '?q=a&q=b'])
      assert.equal((await b.json(`/api/conversations${bad}`)).status, 400, bad);
  });

  test('signing in on a new device revokes the least recently used sessions beyond the cap', async () => {
    const { db, authSessionsTable } = dbm;
    const { MAX_ACTIVE_SESSIONS, listActiveSessionsForUser } =
      await import('../src/lib/authSessions');
    const sub = `sub-sessioncap-${runId}`;
    const first = new Browser();
    await first.signIn({ sub });
    const userId: number = (await first.session()).body.user.id;
    const future = new Date(Date.now() + 3_600_000);
    const old = new Date(Date.now() - 3_600_000);
    await db.insert(authSessionsTable).values(
      Array.from({ length: MAX_ACTIVE_SESSIONS }, (_, i) => ({
        tokenHash: `sessioncap-${runId}-${i}`,
        userId,
        expiresAt: future,
        lastSeenAt: new Date(old.getTime() + i),
      })),
    );
    const second = new Browser();
    await second.signIn({ sub });
    const live = await listActiveSessionsForUser(userId);
    assert.equal(live.length, MAX_ACTIVE_SESSIONS);
    // Both real browsers stay signed in; only seeded stale sessions were revoked.
    assert.equal((await first.session()).body.authenticated, true);
    assert.equal((await second.session()).body.authenticated, true);
    const revoked = await db
      .select({ h: authSessionsTable.tokenHash })
      .from(authSessionsTable)
      .where(eq(authSessionsTable.userId, userId));
    assert.equal(revoked.length, MAX_ACTIVE_SESSIONS + 2);
  });
});
