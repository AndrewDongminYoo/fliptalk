import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import {
  DEFAULT_AZURE_ENDPOINT,
  LANGUAGES,
  TranslatorConfigError,
  TranslatorNotConfiguredError,
  assertValidTranslatorStartupConfig,
  isConfigured,
  resolveTranslatorConfig,
  toAzureCode,
} from '../src/lib/translator';

describe('Translator mode and environment validation', () => {
  test('accepts explicit mock mode in non-production without a key', () => {
    const env = { NODE_ENV: 'development', TRANSLATOR_MODE: 'mock' };
    assert.deepEqual(resolveTranslatorConfig(env), {
      mode: 'mock',
      key: null,
      region: null,
      endpoint: null,
    });
    assert.equal(isConfigured(env), true);
    assert.doesNotThrow(() => assertValidTranslatorStartupConfig(env));
  });

  test('rejects mock mode in production', () => {
    const env = { NODE_ENV: 'production', TRANSLATOR_MODE: 'mock' };
    assert.throws(() => resolveTranslatorConfig(env), TranslatorConfigError);
    assert.equal(isConfigured(env), false);
    assert.throws(
      () => assertValidTranslatorStartupConfig(env),
      TranslatorConfigError,
    );
  });

  test('uses the global endpoint and no region by default', () => {
    const env = { NODE_ENV: 'production', AZURE_TRANSLATOR_KEY: 'key-123' };
    assert.deepEqual(resolveTranslatorConfig(env), {
      mode: 'azure',
      key: 'key-123',
      region: null,
      endpoint: DEFAULT_AZURE_ENDPOINT,
    });
    assert.doesNotThrow(() => assertValidTranslatorStartupConfig(env));
  });

  test('accepts a region and a custom endpoint without a trailing slash', () => {
    const env = {
      NODE_ENV: 'production',
      AZURE_TRANSLATOR_KEY: 'key-123',
      AZURE_TRANSLATOR_REGION: 'southeastasia',
      AZURE_TRANSLATOR_ENDPOINT:
        'https://api-apc.cognitive.microsofttranslator.com/',
    };
    assert.deepEqual(resolveTranslatorConfig(env), {
      mode: 'azure',
      key: 'key-123',
      region: 'southeastasia',
      endpoint: 'https://api-apc.cognitive.microsofttranslator.com',
    });
  });

  test('rejects a non-https endpoint', () => {
    const env = {
      NODE_ENV: 'production',
      AZURE_TRANSLATOR_KEY: 'key-123',
      AZURE_TRANSLATOR_ENDPOINT: 'http://example.test',
    };
    assert.throws(() => resolveTranslatorConfig(env), TranslatorConfigError);
    assert.throws(
      () => assertValidTranslatorStartupConfig(env),
      TranslatorConfigError,
    );
  });

  test('rejects unknown TRANSLATOR_MODE values', () => {
    const env = {
      NODE_ENV: 'development',
      TRANSLATOR_MODE: 'deepl',
      AZURE_TRANSLATOR_KEY: 'abc',
    };
    assert.throws(() => resolveTranslatorConfig(env), TranslatorConfigError);
    assert.equal(isConfigured(env), false);
  });

  test('allows unconfigured startup when neither TRANSLATOR_MODE nor AZURE_TRANSLATOR_KEY is set', () => {
    const env = { NODE_ENV: 'production' };
    assert.doesNotThrow(() => assertValidTranslatorStartupConfig(env));
    assert.throws(
      () => resolveTranslatorConfig(env),
      TranslatorNotConfiguredError,
    );
    assert.equal(isConfigured(env), false);
  });

  test('explicit azure mode without a key fails at startup', () => {
    const env = { NODE_ENV: 'production', TRANSLATOR_MODE: 'azure' };
    assert.throws(
      () => assertValidTranslatorStartupConfig(env),
      TranslatorNotConfiguredError,
    );
  });
});

describe('App language codes map to Azure Translator codes', () => {
  test('maps the script and region variants Azure spells differently', () => {
    assert.equal(toAzureCode('EN-US'), 'en');
    assert.equal(toAzureCode('EN-GB'), 'en');
    assert.equal(toAzureCode('ZH-HANS'), 'zh-Hans');
    assert.equal(toAzureCode('ZH-HANT'), 'zh-Hant');
    assert.equal(toAzureCode('PT-BR'), 'pt');
    assert.equal(toAzureCode('PT-PT'), 'pt-pt');
  });

  test('lower-cases every other supported code', () => {
    const special = new Set([
      'EN-US',
      'EN-GB',
      'ZH-HANS',
      'ZH-HANT',
      'PT-BR',
      'PT-PT',
    ]);
    for (const { code } of LANGUAGES) {
      if (special.has(code)) continue;
      assert.equal(toAzureCode(code), code.toLowerCase());
    }
    assert.equal(LANGUAGES.length, 20);
  });
});

type AzureCall = { url: URL; headers: Headers; body: unknown };

describe('HTTP /api/translate/check against a fake Azure Translator', () => {
  const realFetch = globalThis.fetch;
  let server: Server;
  let base = '';
  let dbm: typeof import('@workspace/db');
  const calls: AzureCall[] = [];
  let azureReply: (call: AzureCall) => Response = () =>
    new Response('[]', { status: 500 });

  before(async () => {
    process.env['NODE_ENV'] = 'test';
    process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
    process.env['TRANSLATE_DAILY_CHAR_CAP'] = '15000';
    globalThis.fetch = (async (
      input: Parameters<typeof fetch>[0],
      init?: RequestInit,
    ) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname.endsWith('microsofttranslator.com')) {
        const call = {
          url,
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)),
        };
        calls.push(call);
        return azureReply(call);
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

  async function withEnv(
    vars: Record<string, string | undefined>,
    run: () => Promise<void>,
  ) {
    const saved = Object.fromEntries(
      Object.keys(vars).map((k) => [k, process.env[k]]),
    );
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    calls.length = 0;
    try {
      await run();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }

  function check(text: string, sourceLang: string, targetLang: string) {
    return realFetch(`${base}/api/translate/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sourceLang, targetLang }),
    });
  }

  test('TRANSLATOR_MODE=mock serves deterministic forward/back translations with zero network calls', async () => {
    await withEnv(
      { TRANSLATOR_MODE: 'mock', AZURE_TRANSLATOR_KEY: undefined },
      async () => {
        const statusRes = await realFetch(`${base}/api/translation/status`);
        assert.equal(statusRes.status, 200);
        assert.deepEqual(await statusRes.json(), {
          configured: true,
          characterCount: null,
          characterLimit: null,
        });

        const res = await check('안녕하세요', 'KO', 'EN-US');
        assert.equal(res.status, 200);
        const body = (await res.json()) as Record<string, string>;
        assert.equal(body['translatedText'], '[EN-US] 안녕하세요');
        assert.equal(body['backTranslatedText'], '[KO] [EN-US] 안녕하세요');
        assert.equal(body['detectedSourceLang'], 'KO');
        assert.equal(calls.length, 0);
      },
    );
  });

  test('sends the key, region, mapped codes and one text item, then translates back', async () => {
    azureReply = (call) =>
      Response.json([
        {
          translations: [
            {
              text: `<${call.url.searchParams.get('to')}>`,
              to: call.url.searchParams.get('to'),
            },
          ],
        },
      ]);
    await withEnv(
      {
        TRANSLATOR_MODE: undefined,
        AZURE_TRANSLATOR_KEY: 'secret-key',
        AZURE_TRANSLATOR_REGION: 'southeastasia',
        AZURE_TRANSLATOR_ENDPOINT: undefined,
      },
      async () => {
        const res = await check('早上好', 'ZH-HANS', 'PT-PT');
        assert.equal(res.status, 200);
        const body = (await res.json()) as Record<string, string>;
        assert.equal(body['translatedText'], '<pt-pt>');
        assert.equal(body['backTranslatedText'], '<zh-Hans>');
        assert.equal(body['detectedSourceLang'], 'ZH');

        assert.equal(calls.length, 2);
        const [forward, back] = calls;
        assert.equal(
          `${forward!.url.origin}${forward!.url.pathname}`,
          `${DEFAULT_AZURE_ENDPOINT}/translate`,
        );
        assert.equal(forward!.url.searchParams.get('api-version'), '3.0');
        assert.equal(forward!.url.searchParams.get('from'), 'zh-Hans');
        assert.equal(forward!.url.searchParams.get('to'), 'pt-pt');
        assert.equal(
          forward!.headers.get('Ocp-Apim-Subscription-Key'),
          'secret-key',
        );
        assert.equal(
          forward!.headers.get('Ocp-Apim-Subscription-Region'),
          'southeastasia',
        );
        assert.deepEqual(forward!.body, [{ Text: '早上好' }]);
        assert.equal(back!.url.searchParams.get('from'), 'pt-pt');
        assert.equal(back!.url.searchParams.get('to'), 'zh-Hans');
        assert.deepEqual(back!.body, [{ Text: '<pt-pt>' }]);
      },
    );
  });

  test('reports a used-up free quota (403001) as its own 503', async () => {
    azureReply = () =>
      Response.json(
        { error: { code: 403001, message: 'free quota exceeded' } },
        { status: 403 },
      );
    await withEnv(
      { TRANSLATOR_MODE: undefined, AZURE_TRANSLATOR_KEY: 'secret-key' },
      async () => {
        const res = await check('hello', 'EN-US', 'KO');
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), {
          error: 'Translation quota is used up',
        });
        assert.equal(calls.length, 1);
      },
    );
  });

  test('maps other provider errors to 502 without echoing the provider body', async () => {
    azureReply = () =>
      Response.json(
        { error: { code: 401000, message: 'secret-key is invalid' } },
        { status: 401 },
      );
    await withEnv(
      { TRANSLATOR_MODE: undefined, AZURE_TRANSLATOR_KEY: 'secret-key' },
      async () => {
        const res = await check('hello', 'EN-US', 'KO');
        assert.equal(res.status, 502);
        assert.deepEqual(await res.json(), {
          error: 'Translation provider request failed',
        });
      },
    );
  });

  test('a misconfigured endpoint returns a safe 503 without calling Azure', async () => {
    await withEnv(
      {
        TRANSLATOR_MODE: undefined,
        AZURE_TRANSLATOR_KEY: 'secret-key',
        AZURE_TRANSLATOR_ENDPOINT: 'http://insecure.test',
      },
      async () => {
        const res = await check('hello', 'EN-US', 'KO');
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), {
          error: 'Translation provider is misconfigured',
        });
        assert.equal(calls.length, 0);
      },
    );
  });
});
