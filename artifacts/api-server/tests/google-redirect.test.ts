import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { FakeGoogle } from './fake-google';

/**
 * Google only accepts redirect URIs registered exactly in Google Cloud
 * Console; a mismatch shows Google's `redirect_uri_mismatch` page, which the
 * app never sees. These checks pin the redirect URI the sign-in start
 * endpoint sends for each domain configuration, so a domain/env change that
 * would break sign-in fails here instead of in front of users.
 *
 * To check that an address is actually registered with Google, run
 * `pnpm --filter @workspace/api-server run check:google-redirect -- <origin>`.
 */

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
process.env['AUTH_LOGIN_STARTS_PER_10_MIN'] = '1000';

const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const DOMAIN_ENV = [
  'AUTH_PUBLIC_ORIGIN',
  'PUBLIC_DOMAINS',
  'REPLIT_DOMAINS',
  'REPLIT_DEV_DOMAIN',
  'REPLIT_DEPLOYMENT',
] as const;

const google = new FakeGoogle();
google.authorizationEndpoint = GOOGLE_AUTHORIZE;
let server: Server;
let port = 0;
let dbm: typeof import('@workspace/db');
let googleLib: typeof import('../src/lib/google');
const savedEnv = Object.fromEntries(DOMAIN_ENV.map((k) => [k, process.env[k]]));

function setDomainEnv(
  env: Partial<Record<(typeof DOMAIN_ENV)[number], string>>,
) {
  for (const k of DOMAIN_ENV) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  googleLib.resetGoogleConfig();
}

/** GET the local server while presenting `host` as the public Host header. */
function getAs(
  host: string,
  path: string,
): Promise<{ status: number; location: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: 'GET', headers: { host } },
      (res) => {
        res.resume();
        resolve({
          status: res.statusCode ?? 0,
          location: res.headers.location ?? '',
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Follows the start endpoint like a browser and checks where it sends users. */
async function assertSendsToGoogle(host: string, expectedOrigin: string) {
  const expected = `${expectedOrigin}/api/auth/google/callback`;
  const hint =
    `Google sign-in must use redirect_uri ${expected}. ` +
    `Make sure exactly this address is listed under "Authorized redirect URIs" ` +
    `in Google Cloud Console (APIs & Services → Credentials → OAuth client), ` +
    `otherwise Google shows redirect_uri_mismatch.`;

  let res = await getAs(host, '/api/auth/google/start?returnTo=/history');
  if (res.status === 303 && res.location.startsWith(expectedOrigin + '/')) {
    // Sign-in started on another host bounces to the canonical origin first.
    const bounced = new URL(res.location);
    res = await getAs(bounced.host, bounced.pathname + bounced.search);
  }
  assert.equal(
    res.status,
    303,
    `/api/auth/google/start did not redirect (status ${res.status}, location "${res.location}"). ${hint}`,
  );
  assert.ok(
    res.location.startsWith(`${GOOGLE_AUTHORIZE}?`),
    `/api/auth/google/start redirected to "${res.location}" instead of ${GOOGLE_AUTHORIZE}. ${hint}`,
  );
  const u = new URL(res.location);
  assert.equal(
    u.searchParams.get('redirect_uri'),
    expected,
    `Sign-in sent redirect_uri "${u.searchParams.get('redirect_uri')}". ${hint}`,
  );
  assert.equal(u.searchParams.get('client_id'), google.clientId);
  assert.equal(u.searchParams.get('response_type'), 'code');
}

before(async () => {
  await google.start();
  process.env['GOOGLE_CLIENT_ID'] = google.clientId;
  process.env['GOOGLE_CLIENT_SECRET'] = google.clientSecret;
  process.env['GOOGLE_ISSUER_URL'] = google.issuer;
  dbm = await import('@workspace/db');
  googleLib = await import('../src/lib/google');
  const app = (await import('../src/app')).default;
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  for (const k of DOMAIN_ENV) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await new Promise((r) => server.close(r));
  await google.stop();
  await dbm.pool.end();
});

describe('Google sign-in redirect URI', () => {
  test('development: uses the workspace dev domain', async () => {
    setDomainEnv({
      REPLIT_DEV_DOMAIN: 'abc-123.picard.replit.dev',
      REPLIT_DOMAINS: 'abc-123.picard.replit.dev',
    });
    await assertSendsToGoogle(
      'abc-123.picard.replit.dev',
      'https://abc-123.picard.replit.dev',
    );
  });

  test('production: PUBLIC_DOMAINS wins over REPLIT_DOMAINS', async () => {
    setDomainEnv({
      PUBLIC_DOMAINS: 'flip-talk.donminzzi.kr,fliptalk.fly.dev',
      REPLIT_DEPLOYMENT: '1',
      REPLIT_DOMAINS: 'flip-talk-translator.replit.app',
    });
    await assertSendsToGoogle(
      'fliptalk.fly.dev',
      'https://flip-talk.donminzzi.kr',
    );
  });

  test('production: uses the first deployment domain, even when started from a custom domain', async () => {
    setDomainEnv({
      REPLIT_DEPLOYMENT: '1',
      REPLIT_DOMAINS: 'flip-talk-translator.replit.app,translate.example.com',
      REPLIT_DEV_DOMAIN: 'abc-123.picard.replit.dev',
    });
    await assertSendsToGoogle(
      'flip-talk-translator.replit.app',
      'https://flip-talk-translator.replit.app',
    );
    await assertSendsToGoogle(
      'translate.example.com',
      'https://flip-talk-translator.replit.app',
    );
  });

  test('AUTH_PUBLIC_ORIGIN pins the origin in production and development', async () => {
    for (const deployment of ['1', undefined]) {
      setDomainEnv({
        AUTH_PUBLIC_ORIGIN: 'https://translate.example.com/',
        REPLIT_DEPLOYMENT: deployment,
        REPLIT_DOMAINS: 'flip-talk-translator.replit.app',
        REPLIT_DEV_DOMAIN: 'abc-123.picard.replit.dev',
      });
      await assertSendsToGoogle(
        'flip-talk-translator.replit.app',
        'https://translate.example.com',
      );
    }
  });

  test('custom domain flip-talk.donminzzi.kr: signs in where it started; the old address hands off to it', async () => {
    setDomainEnv({
      AUTH_PUBLIC_ORIGIN: 'https://flip-talk.donminzzi.kr',
      REPLIT_DEPLOYMENT: '1',
      REPLIT_DOMAINS: 'flip-talk-translator.replit.app,flip-talk.donminzzi.kr',
      REPLIT_DEV_DOMAIN: 'abc-123.picard.replit.dev',
    });
    // Started on the custom domain: no bounce, Google returns there.
    const direct = await getAs(
      'flip-talk.donminzzi.kr',
      '/api/auth/google/start?returnTo=/history',
    );
    assert.equal(direct.status, 303);
    assert.equal(
      new URL(direct.location).searchParams.get('redirect_uri'),
      'https://flip-talk.donminzzi.kr/api/auth/google/callback',
    );
    // Started on the old replit.app address: bounces to the custom domain.
    const old = await getAs(
      'flip-talk-translator.replit.app',
      '/api/auth/google/start?returnTo=/history',
    );
    assert.equal(old.status, 303);
    assert.equal(
      old.location,
      'https://flip-talk.donminzzi.kr/api/auth/google/start?returnTo=%2Fhistory',
    );
    await assertSendsToGoogle(
      'flip-talk-translator.replit.app',
      'https://flip-talk.donminzzi.kr',
    );
    const { allowedOrigins } = await import('../src/lib/origins');
    assert.ok(allowedOrigins().has('https://flip-talk.donminzzi.kr'));
  });

  test('the redirect URI never follows the request Host header', async () => {
    setDomainEnv({
      REPLIT_DEPLOYMENT: '1',
      REPLIT_DOMAINS: 'flip-talk-translator.replit.app',
    });
    const res = await getAs('evil.example.com', '/api/auth/google/start');
    assert.equal(res.status, 303);
    assert.ok(
      res.location.startsWith('https://flip-talk-translator.replit.app/'),
      `start on a foreign host redirected to "${res.location}"`,
    );
  });
});
