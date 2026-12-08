import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { canonicalRedirect, createAppServer } from '../server.mjs';

let server;
let origin;
const production = 'https://flip-talk.donminzzi.kr';

before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

test('built homepage contains Korean product explanation without JavaScript or API access', async () => {
  const response = await fetch(`${origin}/`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<html lang="ko">/);
  assert.match(html, /<h1[^>]*>\s*마주보기 번역/);
  assert.match(html, /180도/);
  assert.match(html, /다시 번역된 뜻을 확인/);
  assert.doesNotMatch(html, /실시간/);
  assert.match(html, /승인한 메시지만/);
  assert.match(html, /<ol>[\s\S]*언어를\s+선택[\s\S]*<\/ol>/);
  assert.doesNotMatch(html, /built on Replit|Update this description/);
  assert.doesNotMatch(
    html,
    /ft_sid|ft_auth|owner_id|maju.activeConversationId/,
  );
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  assert.match(html, /<section\s+id="public-product"/);
  const schema = JSON.parse(
    html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1],
  );
  assert.equal(schema['@type'], 'WebApplication');
  assert.equal(schema.url, `${production}/`);
  assert.match(schema.description, /다시 번역된 뜻을 확인/);
});

test('social tags point to a real branded 1200 × 630 raster image', async () => {
  const html = await (await fetch(origin)).text();
  // A `?v=N` query busts social crawler caches after the card changes.
  const imageUrls = ['og:image', 'twitter:image'].map((name) => {
    const match = html.match(
      new RegExp(
        `(?:property|name)="${name}"\\s+content="(${production}/share-card\\.png(?:\\?v=\\d+)?)"`,
      ),
    );
    assert.ok(match, name);
    return match[1];
  });
  assert.equal(new Set(imageUrls).size, 1);
  for (const name of [
    'og:image:alt',
    'twitter:image:alt',
    'og:site_name',
    'og:url',
  ]) {
    assert.match(
      html,
      new RegExp(`(?:property|name)="${name}"\\s+content="[^"]+"`),
    );
  }
  const descriptions = [
    ...html.matchAll(
      /<meta\s+(?:name|property)="(?:description|og:description|twitter:description)"\s+content="([^"]+)"/g,
    ),
  ].map((m) => m[1]);
  assert.equal(descriptions.length, 3);
  assert.equal(new Set(descriptions).size, 1);
  const response = await fetch(imageUrls[0].replace(production, origin));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  const image = Buffer.from(await response.arrayBuffer());
  assert.equal(image.subarray(1, 4).toString(), 'PNG');
  assert.equal(image.readUInt32BE(16), 1200);
  assert.equal(image.readUInt32BE(20), 630);
});

test('private history and account routes work on direct navigation but never expose session data or indexable metadata', async () => {
  for (const path of [
    '/history',
    '/history/',
    '/history/123',
    '/history/123?view=all',
    '/account',
    '/account/',
    '/account?auth_error=cancelled',
  ]) {
    const response = await fetch(`${origin}${path}`);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const html = await response.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
    assert.match(
      html,
      path.startsWith('/account')
        ? /<title>계정 \| 마주보기 번역/
        : /<title>비공개 대화 기록/,
    );
    assert.match(
      html,
      /Google 계정 또는 이 브라우저의 게스트 기록|Google 계정 로그인 상태/,
    );
    assert.match(html, /<div id="root"><\/div>/);
    assert.match(html, /<section\s+hidden\s+id="public-product"/);
    assert.doesNotMatch(
      html,
      /application\/ld\+json|rel="canonical"|property="og:|name="twitter:/,
    );
    assert.doesNotMatch(
      html,
      /ft_sid|ft_auth|owner_id|csrf|maju.activeConversationId/,
    );
  }
});

test('unknown URLs and missing assets return HTTP 404, not the app shell', async () => {
  for (const path of [
    '/not-a-real-page',
    '/history/123/extra',
    '/account/settings',
    '/assets/missing.js',
    '/index.html',
    '/src/main.tsx',
    '/.git/config',
  ]) {
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(`${origin}${path}`, { method });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
      const html = await response.text();
      if (method === 'GET') {
        assert.match(html, /페이지를 찾을 수 없습니다/);
        assert.doesNotMatch(html, /id="root"|og:title/);
      } else assert.equal(html, '');
    }
  }
});

test('only the public homepage and privacy policy are listed for indexing', async () => {
  const robots = await (await fetch(`${origin}/robots.txt`)).text();
  assert.match(robots, /Disallow: \/history/);
  assert.match(robots, /Disallow: \/account/);
  assert.match(
    robots,
    /Sitemap: https:\/\/flip-talk\.donminzzi\.kr\/sitemap\.xml/,
  );
  const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
  assert.equal((sitemap.match(/<loc>/g) ?? []).length, 2);
  assert.match(sitemap, /<loc>https:\/\/flip-talk\.donminzzi\.kr\/<\/loc>/);
  assert.match(
    sitemap,
    /<loc>https:\/\/flip-talk\.donminzzi\.kr\/privacy<\/loc>/,
  );
  // The terms are a draft that is not reviewed yet, so they stay out of the sitemap.
  assert.doesNotMatch(sitemap, /\/terms</);
});

test('privacy policy is a standalone public page for the Google consent screen', async () => {
  const response = await fetch(`${origin}/privacy`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.equal(response.headers.get('x-robots-tag'), null);
  const html = await response.text();
  assert.match(html, /<h1>개인정보처리방침<\/h1>/);
  assert.match(html, /openid/);
  assert.match(html, /국외 이전/);
  assert.match(html, /Azure AI\s+Translator/);
  assert.doesNotMatch(html, /DeepL/);
  assert.match(html, /Limited Use/);
  assert.match(
    html,
    /rel="canonical"\s+href="https:\/\/flip-talk\.donminzzi\.kr\/privacy"/,
  );
  assert.doesNotMatch(html, /<script/);
  // Only the clean URL is public; the file itself is not an alias.
  assert.equal((await fetch(`${origin}/privacy.html`)).status, 404);
  assert.equal((await fetch(`${origin}/privacy/extra`)).status, 404);
  const home = await (await fetch(`${origin}/`)).text();
  assert.match(home, /<a href="\/privacy">개인정보처리방침<\/a>/);
});

test('terms of service is a standalone public page linked next to the privacy policy', async () => {
  for (const method of ['GET', 'HEAD']) {
    const response = await fetch(`${origin}/terms`, { method });
    assert.equal(response.status, 200, method);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.equal(response.headers.get('x-robots-tag'), null);
  }
  const html = await (await fetch(`${origin}/terms`)).text();
  assert.match(html, /<html lang="ko">/);
  assert.match(html, /<h1>이용약관<\/h1>/);
  assert.match(html, /<title>이용약관 \| 마주보기 번역<\/title>/);
  // A draft must not be indexed; links on it may still be followed.
  assert.match(html, /초안\(운영자 검토 전\)/);
  assert.match(html, /<meta name="robots" content="noindex, follow"/);
  assert.match(html, /Azure AI\s+Translator/);
  assert.doesNotMatch(html, /DeepL/);
  assert.match(html, /틀리거나/);
  assert.match(html, /계정을 삭제/);
  assert.match(html, /<section lang="en"/);
  assert.match(html, /Acceptable use/);
  assert.match(html, /can be wrong/);
  assert.match(html, /<a href="\/privacy">/);
  assert.match(
    html,
    /rel="canonical"\s+href="https:\/\/flip-talk\.donminzzi\.kr\/terms"/,
  );
  assert.doesNotMatch(html, /<script/);
  assert.equal((await fetch(`${origin}/terms.html`)).status, 404);
  assert.equal((await fetch(`${origin}/terms/extra`)).status, 404);
  const home = await (await fetch(`${origin}/`)).text();
  assert.match(home, /<a href="\/terms">이용약관<\/a>/);
  const privacy = await (await fetch(`${origin}/privacy`)).text();
  assert.match(privacy, /<a href="\/terms">이용약관<\/a>/);
  const account = await readFile(
    new URL('../src/pages/account.tsx', import.meta.url),
    'utf8',
  );
  assert.match(account, /href="\/privacy"[\s\S]{0,400}href="\/terms"/);
});

test('fonts are deliberately loaded from HTML without blocking text on external stylesheets', async () => {
  const html = await (await fetch(origin)).text();
  assert.doesNotMatch(html, /family=Inter/);
  const fonts = [
    ...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="https:[^>]*>/g),
  ];
  assert.equal(fonts.length, 2);
  for (const [font] of fonts) {
    assert.match(font, /media="print"/);
    assert.match(font, /onload="this\.media\s*=\s*'all'"/);
  }
  const css = await readFile(
    new URL('../src/index.css', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(css, /@import url\(['"]https:/);
  assert.match(html, /rel="preconnect" href="https:\/\/cdn.jsdelivr.net"/);
});

test('built scripts and styles are served with correct MIME types, and HEAD has no body', async () => {
  const html = await (await fetch(origin)).text();
  const assets = [
    ...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g),
  ].map((m) => m[1]);
  assert.ok(assets.length >= 2);
  for (const asset of assets) {
    const response = await fetch(`${origin}${asset}`);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get('content-type'),
      asset.endsWith('.js') ? /javascript/ : /css/,
    );
  }
  // GitHub #3: the main script is the largest download before the first
  // screen, so it must reach browsers compressed.
  const script = assets.find((a) => a.endsWith('.js'));
  const plain = await fetch(`${origin}${script}`, {
    headers: { 'Accept-Encoding': 'identity' },
  });
  assert.equal(plain.headers.get('content-encoding'), null);
  const plainBytes = (await plain.arrayBuffer()).byteLength;
  for (const [accept, coding] of [
    ['gzip, deflate, br', 'br'],
    ['gzip', 'gzip'],
    ['br;q=0, gzip', 'gzip'],
  ]) {
    // node:http keeps the raw body; fetch() would decode it transparently.
    const raw = await new Promise((resolve, reject) => {
      http
        .get(
          `${origin}${script}`,
          { headers: { 'Accept-Encoding': accept } },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
              resolve({ headers: res.headers, body: Buffer.concat(chunks) }),
            );
          },
        )
        .on('error', reject);
    });
    assert.equal(raw.headers['content-encoding'], coding, accept);
    assert.match(raw.headers['content-type'], /javascript/);
    assert.match(raw.headers.vary, /Accept-Encoding/);
    assert.ok(raw.body.length < plainBytes / 2, `${coding} copy is smaller`);
    const decoded =
      coding === 'br' ? brotliDecompressSync(raw.body) : gunzipSync(raw.body);
    assert.equal(decoded.length, plainBytes);
  }
  // Compressed copies are not separately addressable files.
  assert.equal((await fetch(`${origin}${script}.br`)).status, 404);
  const head = await fetch(origin, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${origin}/%00`)).status, 400);
  assert.equal((await fetch(`${origin}/%E0%A4%A`)).status, 400);
});

test('published site moves visitors from the old replit.app address to the custom domain', async () => {
  const env = {
    REPLIT_DEPLOYMENT: '1',
    AUTH_PUBLIC_ORIGIN: 'https://flip-talk.donminzzi.kr',
    REPLIT_DOMAINS: 'flip-talk-translator.replit.app,flip-talk.donminzzi.kr',
  };
  const published = createAppServer({ env });
  await new Promise((resolve) => published.listen(0, '127.0.0.1', resolve));
  const { port } = published.address();
  const { request } = await import('node:http');
  const getAs = (host, path) =>
    new Promise((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path, method: 'GET', headers: { host } },
        (res) => {
          res.resume();
          resolve({ status: res.statusCode, location: res.headers.location });
        },
      );
      req.on('error', reject);
      req.end();
    });
  try {
    for (const path of ['/', '/history/12?view=all', '/privacy']) {
      const res = await getAs('flip-talk-translator.replit.app', path);
      assert.equal(res.status, 301, path);
      assert.equal(res.location, `${production}${path}`);
    }
    // A path that looks like another host stays on the custom domain.
    const sneaky = await getAs(
      'flip-talk-translator.replit.app',
      '//evil.example/',
    );
    assert.ok(sneaky.location.startsWith(`${production}/`));
    // The custom domain itself and unknown hosts are served, never redirected.
    for (const host of [
      'flip-talk.donminzzi.kr',
      'evil.example.com',
      '127.0.0.1',
    ]) {
      assert.equal((await getAs(host, '/')).status, 200, host);
    }
  } finally {
    await new Promise((resolve) => published.close(resolve));
  }
  // Development and task previews never redirect.
  const { REPLIT_DEPLOYMENT: _, ...dev } = env;
  const devServer = createAppServer({ env: dev });
  await new Promise((resolve) => devServer.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${devServer.address().port}/`, {
      redirect: 'manual',
    });
    assert.equal(res.status, 200);
  } finally {
    await new Promise((resolve) => devServer.close(resolve));
  }
});

test('a production deployment with PUBLIC_DOMAINS moves the platform address to the custom domain', async () => {
  const env = {
    NODE_ENV: 'production',
    AUTH_PUBLIC_ORIGIN: 'https://flip-talk.donminzzi.kr',
    PUBLIC_DOMAINS: 'fliptalk.fly.dev,flip-talk.donminzzi.kr',
  };
  const fakeReq = (host) => ({ headers: { host }, url: '/history/3' });
  assert.equal(
    canonicalRedirect(fakeReq('fliptalk.fly.dev'), env),
    `${production}/history/3`,
  );
  assert.equal(canonicalRedirect(fakeReq('flip-talk.donminzzi.kr'), env), null);
  assert.equal(canonicalRedirect(fakeReq('evil.example.com'), env), null);
  // Outside production the same hosts are served directly.
  assert.equal(
    canonicalRedirect(fakeReq('fliptalk.fly.dev'), {
      ...env,
      NODE_ENV: 'development',
    }),
    null,
  );
});

test('an api handler receives every /api request before any redirect', async () => {
  const seen = [];
  const api = (req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"api":true}');
  };
  const env = {
    NODE_ENV: 'production',
    AUTH_PUBLIC_ORIGIN: 'https://flip-talk.donminzzi.kr',
    PUBLIC_DOMAINS: 'fliptalk.fly.dev',
  };
  const combined = createAppServer({ env, api });
  await new Promise((resolve) => combined.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${combined.address().port}`;
  try {
    const post = await fetch(`${base}/api/translate/check?x=1`, {
      method: 'POST',
      body: '{}',
    });
    assert.equal(post.status, 200);
    assert.deepEqual(await post.json(), { api: true });
    assert.equal((await fetch(`${base}/api`)).status, 200);
    // Only the /api prefix is handed over; look-alike paths stay documents.
    assert.equal((await fetch(`${base}/apiary`)).status, 404);
    assert.equal((await fetch(base)).status, 200);
    assert.deepEqual(seen, ['POST /api/translate/check?x=1', 'GET /api']);
  } finally {
    await new Promise((resolve) => combined.close(resolve));
  }
});
