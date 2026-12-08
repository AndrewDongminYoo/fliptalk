import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

/**
 * The automatic redirect check that published deployments run at startup.
 * Google is replaced by a stub fetch that mimics its answers: a 302 to the
 * consent page for registered addresses, a 302 to its error page (with the
 * error code inside a base64url protobuf) for unregistered ones.
 */

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';

const ENV = [
  'AUTH_PUBLIC_ORIGIN',
  'PUBLIC_DOMAINS',
  'REPLIT_DOMAINS',
  'REPLIT_DEV_DOMAIN',
  'REPLIT_DEPLOYMENT',
  'GOOGLE_CLIENT_ID',
] as const;
const savedEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;

const lib = await import('../src/lib/googleRedirectCheck');

function setEnv(env: Partial<Record<(typeof ENV)[number], string>>) {
  for (const k of ENV) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
}

/** Stub Google: accepts only the given redirect URIs. */
function fakeGoogle(registered: string[]) {
  const asked: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const redirectUri = url.searchParams.get('redirect_uri') ?? '';
    asked.push(redirectUri);
    const location = registered.includes(redirectUri)
      ? 'https://accounts.google.com/v3/signin/identifier?flowName=x'
      : 'https://accounts.google.com/signin/oauth/error?authError=' +
        Buffer.from('\n\x15redirect_uri_mismatch\x12\x01x').toString(
          'base64url',
        );
    return new Response(null, { status: 302, headers: { location } });
  }) as typeof fetch;
  return { impl, asked };
}

afterEach(() => {
  setEnv(savedEnv as Record<string, string>);
  globalThis.fetch = realFetch;
});

describe('Google redirect check', () => {
  test('reports the exact address to register on redirect_uri_mismatch', async () => {
    const google = fakeGoogle([]);
    const r = await lib.checkGoogleRedirect(
      'client',
      'example.com',
      google.impl,
    );
    assert.equal(r.ok, false);
    assert.equal(r.error, 'redirect_uri_mismatch');
    assert.equal(r.redirectUri, 'https://example.com/api/auth/google/callback');
    assert.match(
      lib.describeRedirectCheck(r),
      /^https:\/\/example\.com\/api\/auth\/google\/callback is not registered\. Add exactly this address/,
    );
  });

  test('network failures are reported, not thrown', async () => {
    const r = await lib.checkGoogleRedirect(
      'client',
      'example.com',
      (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    );
    assert.equal(r.ok, false);
    assert.match(r.error ?? '', /offline/);
  });

  test('checks every production domain, including custom domains', async () => {
    setEnv({
      REPLIT_DEPLOYMENT: '1',
      GOOGLE_CLIENT_ID: 'client',
      REPLIT_DOMAINS: 'app.replit.app,www.custom.example, app.replit.app',
      AUTH_PUBLIC_ORIGIN: 'https://app.replit.app',
    });
    assert.deepEqual(lib.productionOrigins(), [
      'https://app.replit.app',
      'https://www.custom.example',
    ]);
    const google = fakeGoogle([
      'https://app.replit.app/api/auth/google/callback',
    ]);
    const results = await lib.checkProductionRedirects(google.impl);
    assert.deepEqual(
      results.map((r) => [r.redirectUri, r.ok]),
      [
        ['https://app.replit.app/api/auth/google/callback', true],
        ['https://www.custom.example/api/auth/google/callback', false],
      ],
    );
  });

  test('runs automatically in a published deployment', async () => {
    setEnv({
      REPLIT_DEPLOYMENT: '1',
      GOOGLE_CLIENT_ID: 'client',
      REPLIT_DOMAINS: 'app.replit.app',
    });
    const google = fakeGoogle([]);
    globalThis.fetch = google.impl;
    const stop = lib.startGoogleRedirectCheck();
    stop();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(google.asked, [
      'https://app.replit.app/api/auth/google/callback',
    ]);
  });

  test('never runs in development or task previews', async () => {
    setEnv({
      GOOGLE_CLIENT_ID: 'client',
      REPLIT_DEV_DOMAIN: 'task-preview.replit.dev',
      REPLIT_DOMAINS: 'task-preview.replit.dev',
    });
    const google = fakeGoogle([]);
    globalThis.fetch = google.impl;
    const stop = lib.startGoogleRedirectCheck();
    stop();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(google.asked, []);
  });
});
