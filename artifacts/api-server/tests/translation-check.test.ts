import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';

/**
 * POST /api/translate/check translates a draft to the partner's language and
 * back. Azure Translator is replaced by a fake that tags each translation with
 * its target language, so the test can see both legs and the languages they
 * used.
 */

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = process.env['LOG_LEVEL'] ?? 'silent';
process.env['AZURE_TRANSLATOR_KEY'] = 'test-key';
// Small global cap: one check of a 5000-character draft fits, two do not when
// both legs are charged.
process.env['TRANSLATE_DAILY_CHAR_CAP'] = '15000';

type ProviderCall = { text: string; from: string; to: string };
const providerCalls: ProviderCall[] = [];
const realFetch = globalThis.fetch;
let providerFailure: number | 'transport' | 'malformed' | 'empty' | null = null;

globalThis.fetch = (async (
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (
    url.origin !== 'https://api.cognitive.microsofttranslator.com' ||
    url.pathname !== '/translate'
  ) {
    return realFetch(input, init);
  }
  const body = JSON.parse(String(init?.body)) as { Text: string }[];
  const text = body[0]!.Text;
  const from = url.searchParams.get('from')!;
  const to = url.searchParams.get('to')!;
  providerCalls.push({ text, from, to });
  if (providerFailure === 'transport')
    throw new TypeError('provider private details');
  if (providerFailure === 'malformed') return new Response('not json');
  if (providerFailure === 'empty') return Response.json([]);
  if (typeof providerFailure === 'number')
    return new Response('provider private details', {
      status: providerFailure,
    });
  return Response.json([
    {
      translations: [{ text: `${to}:${text.replace(/^[a-zA-Z-]+:/, '')}`, to }],
    },
  ]);
}) as typeof fetch;

let server: Server;
let base = '';
let dbm: typeof import('@workspace/db');

before(async () => {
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

beforeEach(() => {
  providerCalls.length = 0;
  providerFailure = null;
});

function check(text: string, sourceLang = 'KO', targetLang = 'EN-US') {
  return realFetch(`${base}/api/translate/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, sourceLang, targetLang }),
  });
}

describe('POST /api/translate/check', () => {
  test('returns the forward translation and the back-translation', async () => {
    const res = await check('차 좀 빼 주세요');
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, string>;
    assert.equal(body['translatedText'], 'en:차 좀 빼 주세요');
    assert.equal(body['backTranslatedText'], 'ko:차 좀 빼 주세요');
    assert.equal(body['detectedSourceLang'], 'KO');
    assert.deepEqual(providerCalls, [
      { text: '차 좀 빼 주세요', from: 'ko', to: 'en' },
      { text: 'en:차 좀 빼 주세요', from: 'en', to: 'ko' },
    ]);
  });

  test('rejects a draft with only whitespace without calling the provider', async () => {
    const res = await check('   ');
    assert.equal(res.status, 400);
    assert.equal(providerCalls.length, 0);
  });

  test('returns 503 when no translator key is configured', async () => {
    const saved = process.env['AZURE_TRANSLATOR_KEY'];
    delete process.env['AZURE_TRANSLATOR_KEY'];
    try {
      const res = await check('안녕하세요');
      assert.equal(res.status, 503);
      assert.equal(providerCalls.length, 0);
    } finally {
      process.env['AZURE_TRANSLATOR_KEY'] = saved;
    }
  });

  for (const failure of [
    'transport',
    'malformed',
    'empty',
    403,
    429,
    456,
    500,
  ] as const) {
    test(`provider failure ${failure} returns a safe, consistent 502`, async () => {
      providerFailure = failure;
      const res = await check('hello');
      assert.equal(res.status, 502);
      assert.deepEqual(await res.json(), {
        error: 'Translation provider request failed',
      });
      assert.equal(providerCalls.length, 1);
    });
  }

  test('charges both legs against the character quota', async () => {
    // The first test used a few characters; one 5000-character check
    // (5000 + 5003 characters) still fits under the 15000 cap.
    const draft = 'a'.repeat(5000);
    const first = await check(draft);
    assert.equal(first.status, 200);
    // A second check needs 5000 more for its forward leg, which exceeds the cap
    // only because the first check's back-translation was charged too.
    const second = await check(draft);
    assert.equal(second.status, 429);
    assert.ok(second.headers.get('retry-after'));
  });
});
