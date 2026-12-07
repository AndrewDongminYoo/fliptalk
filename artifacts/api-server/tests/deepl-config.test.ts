import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import {
  DeepLConfigError,
  DeepLNotConfiguredError,
  assertValidDeepLStartupConfig,
  isConfigured,
  resolveDeepLConfig,
} from '../src/lib/deepl';

describe('DeepL tier and environment validation', () => {
  test('accepts explicit mock tier in non-production without a key', () => {
    const env = { NODE_ENV: 'development', DEEPL_TIER: 'mock' };
    assert.deepEqual(resolveDeepLConfig(env), {
      tier: 'mock',
      key: null,
      baseUrl: null,
    });
    assert.equal(isConfigured(env), true);
    assert.doesNotThrow(() => assertValidDeepLStartupConfig(env));
  });

  test('rejects mock tier in production', () => {
    const env = { NODE_ENV: 'production', DEEPL_TIER: 'mock' };
    assert.throws(() => resolveDeepLConfig(env), DeepLConfigError);
    assert.equal(isConfigured(env), false);
    assert.throws(() => assertValidDeepLStartupConfig(env), DeepLConfigError);
  });

  test('accepts free tier with :fx key in development', () => {
    const env = {
      NODE_ENV: 'development',
      DEEPL_TIER: 'free',
      DEEPL_API_KEY: 'abc123:fx',
    };
    assert.deepEqual(resolveDeepLConfig(env), {
      tier: 'free',
      key: 'abc123:fx',
      baseUrl: 'https://api-free.deepl.com',
    });
    assert.equal(isConfigured(env), true);
  });

  test('rejects free tier with a Pro key', () => {
    const env = {
      NODE_ENV: 'development',
      DEEPL_TIER: 'free',
      DEEPL_API_KEY: 'pro-key-without-suffix',
    };
    assert.throws(() => resolveDeepLConfig(env), DeepLConfigError);
    assert.equal(isConfigured(env), false);
    assert.throws(() => assertValidDeepLStartupConfig(env), DeepLConfigError);
  });

  test('accepts pro tier with non-:fx key in production', () => {
    const env = {
      NODE_ENV: 'production',
      DEEPL_TIER: 'pro',
      DEEPL_API_KEY: 'pro-key-12345',
    };
    assert.deepEqual(resolveDeepLConfig(env), {
      tier: 'pro',
      key: 'pro-key-12345',
      baseUrl: 'https://api.deepl.com',
    });
    assert.equal(isConfigured(env), true);
    assert.doesNotThrow(() => assertValidDeepLStartupConfig(env));
  });

  test('rejects pro tier with a Free :fx key', () => {
    const env = {
      NODE_ENV: 'production',
      DEEPL_TIER: 'pro',
      DEEPL_API_KEY: 'free-key:fx',
    };
    assert.throws(() => resolveDeepLConfig(env), DeepLConfigError);
    assert.equal(isConfigured(env), false);
    assert.throws(() => assertValidDeepLStartupConfig(env), DeepLConfigError);
  });

  test('blocks Free :fx key in production without opt-in (inferred and explicit)', () => {
    for (const env of [
      { NODE_ENV: 'production', DEEPL_API_KEY: 'free-key:fx' },
      {
        NODE_ENV: 'production',
        DEEPL_TIER: 'free',
        DEEPL_API_KEY: 'free-key:fx',
      },
    ]) {
      assert.throws(() => resolveDeepLConfig(env), DeepLConfigError);
      assert.equal(isConfigured(env), false);
      assert.throws(() => assertValidDeepLStartupConfig(env), DeepLConfigError);
    }
  });

  test('allows Free :fx key in production only when DEEPL_ALLOW_FREE_IN_PROD=true', () => {
    const env = {
      NODE_ENV: 'production',
      DEEPL_API_KEY: 'free-key:fx',
      DEEPL_ALLOW_FREE_IN_PROD: 'true',
    };
    assert.deepEqual(resolveDeepLConfig(env), {
      tier: 'free',
      key: 'free-key:fx',
      baseUrl: 'https://api-free.deepl.com',
    });
    assert.equal(isConfigured(env), true);
    assert.doesNotThrow(() => assertValidDeepLStartupConfig(env));
  });

  test('rejects unknown DEEPL_TIER values', () => {
    const env = {
      NODE_ENV: 'development',
      DEEPL_TIER: 'enterprise',
      DEEPL_API_KEY: 'abc',
    };
    assert.throws(() => resolveDeepLConfig(env), DeepLConfigError);
    assert.equal(isConfigured(env), false);
  });

  test('allows unconfigured startup when neither DEEPL_TIER nor DEEPL_API_KEY is set', () => {
    const env = { NODE_ENV: 'production' };
    assert.doesNotThrow(() => assertValidDeepLStartupConfig(env));
    assert.throws(() => resolveDeepLConfig(env), DeepLNotConfiguredError);
    assert.equal(isConfigured(env), false);
  });
});

describe('HTTP /api/translate/check with mock tier and misconfiguration guard', () => {
  const realFetch = globalThis.fetch;
  let server: Server;
  let base = '';
  let dbm: typeof import('@workspace/db');
  let deeplNetworkCalls = 0;

  before(async () => {
    process.env['NODE_ENV'] = 'test';
    process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
    process.env['TRANSLATE_DAILY_CHAR_CAP'] = '15000';
    globalThis.fetch = (async (
      input: Parameters<typeof fetch>[0],
      init?: RequestInit,
    ) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('deepl.com')) {
        deeplNetworkCalls += 1;
        throw new Error(`Unexpected DeepL network call to ${url}`);
      }
      return realFetch(input, init);
    }) as typeof fetch;

    dbm = await import('@workspace/db');
    const app = (await import('../src/app')).default;
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await new Promise((r) => server.close(r));
    await dbm.pool.end();
  });

  test('DEEPL_TIER=mock serves deterministic forward/back translations with zero network calls', async () => {
    const prevTier = process.env['DEEPL_TIER'];
    const prevKey = process.env['DEEPL_API_KEY'];
    process.env['DEEPL_TIER'] = 'mock';
    delete process.env['DEEPL_API_KEY'];
    deeplNetworkCalls = 0;
    try {
      const statusRes = await realFetch(`${base}/api/translation/status`);
      assert.equal(statusRes.status, 200);
      assert.deepEqual(await statusRes.json(), {
        configured: true,
        characterCount: null,
        characterLimit: null,
      });

      const res = await realFetch(`${base}/api/translate/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: '안녕하세요',
          sourceLang: 'KO',
          targetLang: 'EN-US',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, string>;
      assert.equal(body['translatedText'], '[EN-US] 안녕하세요');
      assert.equal(body['backTranslatedText'], '[KO] [EN-US] 안녕하세요');
      assert.equal(body['detectedSourceLang'], 'KO');
      assert.equal(deeplNetworkCalls, 0);
    } finally {
      if (prevTier === undefined) delete process.env['DEEPL_TIER'];
      else process.env['DEEPL_TIER'] = prevTier;
      if (prevKey === undefined) delete process.env['DEEPL_API_KEY'];
      else process.env['DEEPL_API_KEY'] = prevKey;
    }
  });

  test('mismatched DEEPL_TIER=pro with :fx key returns safe 503 without calling DeepL', async () => {
    const prevTier = process.env['DEEPL_TIER'];
    const prevKey = process.env['DEEPL_API_KEY'];
    process.env['DEEPL_TIER'] = 'pro';
    process.env['DEEPL_API_KEY'] = 'free-key:fx';
    deeplNetworkCalls = 0;
    try {
      const res = await realFetch(`${base}/api/translate/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'hello',
          sourceLang: 'EN-US',
          targetLang: 'KO',
        }),
      });
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), {
        error: 'Translation provider is misconfigured',
      });
      assert.equal(deeplNetworkCalls, 0);
    } finally {
      if (prevTier === undefined) delete process.env['DEEPL_TIER'];
      else process.env['DEEPL_TIER'] = prevTier;
      if (prevKey === undefined) delete process.env['DEEPL_API_KEY'];
      else process.env['DEEPL_API_KEY'] = prevKey;
    }
  });
});
