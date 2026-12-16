import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';

/**
 * Browser coverage for the account lifecycle against a stateful mock API.
 * The real OAuth exchange, session storage and ownership checks are covered
 * by the API server's provider-mocked tests; here we verify what the screen
 * does with identity changes.
 */

const baseURL = process.env.TEST_BASE_URL || 'http://127.0.0.1:80';

const LANGS = [
  {
    code: 'EN-US',
    nativeName: 'English (US)',
    name: 'English',
    speechLocale: 'en-US',
  },
  { code: 'KO', nativeName: '한국어', name: 'Korean', speechLocale: 'ko-KR' },
];
const ALICE = {
  id: 7,
  email: 'alice@example.com',
  name: 'Alice',
  picture: null,
};

/** Shared "server": conversations keyed by owner, like the real API. */
function createServer() {
  let nextId = 100;
  const convs = new Map(); // id -> { owner, conv, messages }
  const devices = new Map(); // session id -> { state, os, browser, revoked }
  let nextDevice = 1;
  const now = () => new Date().toISOString();
  return {
    convs,
    devices,
    /** Registers a signed-in device (account session) for a browser state. */
    signInDevice(state, os, browser) {
      const id = nextDevice++;
      devices.set(id, { state, os, browser, revoked: false });
      state.deviceId = id;
      return id;
    },
    add(owner, title, text) {
      const id = nextId++;
      convs.set(id, {
        owner,
        conv: {
          id,
          title,
          topLang: 'EN-US',
          bottomLang: 'KO',
          createdAt: now(),
          updatedAt: now(),
        },
        messages: text
          ? [
              {
                id: id * 10,
                conversationId: id,
                speaker: 'bottom',
                originalText: text,
                translatedText: text,
                sourceLang: 'KO',
                targetLang: 'EN-US',
                createdAt: now(),
              },
            ]
          : [],
      });
      return id;
    },
    /** Installs the mock API on a browser context with its own cookie-ish state. */
    async attach(context, state) {
      state.calls = [];
      state.sessionUrls = [];
      await context.route('**/api/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const path = url.pathname;
        const method = req.method();
        state.calls.push(`${method} ${path}`);
        if (path === '/api/auth/session') state.sessionUrls.push(url.search);
        const owner = state.user
          ? `user:${state.user.id}`
          : `guest:${state.guestId}`;
        const json = (body, status = 200) =>
          route.fulfill({ status, json: body });
        if (path === '/api/auth/session' && state.sessionDown) {
          return json({ error: 'Service unavailable' }, 503);
        }
        if (path === '/api/auth/session') {
          // Like the real server, the session endpoint clears the stale cookie.
          const expired = !!state.expiredOnData;
          if (expired) {
            state.expiredOnData = false;
            state.user = null;
          }
          const sessionOwner = state.user
            ? `user:${state.user.id}`
            : `guest:${state.guestId}`;
          // Like the real server: the remembered conversation comes back only
          // when the identity this answer reports owns it.
          const askedId = url.searchParams.get('conversationId');
          let conversation;
          if (method === 'POST') {
            // Starts the first conversation under the identity reported.
            conversation = expired
              ? null
              : {
                  ...convs.get(this.add(sessionOwner, null)).conv,
                  messages: [],
                };
          } else if (askedId !== null) {
            const c = convs.get(Number(askedId));
            conversation =
              !expired && c && c.owner === sessionOwner
                ? { ...c.conv, messages: c.messages }
                : null;
          }
          return json({
            ...(conversation !== undefined && { conversation }),
            authenticated: !!state.user,
            googleConfigured: state.googleConfigured ?? true,
            expired,
            user: state.user ?? null,
            csrfToken: state.user ? 'csrf-' + state.user.id : null,
            guestConversationCount: state.user
              ? [...convs.values()].filter(
                  (c) => c.owner === `guest:${state.guestId}`,
                ).length
              : 0,
          });
        }
        if (path === '/api/auth/logout') {
          assert.deepEqual(req.postDataJSON(), {
            csrfToken: 'csrf-' + state.user.id,
          });
          state.user = null;
          return route.fulfill({ status: 204 });
        }
        if (path === '/api/auth/sessions' && method === 'GET') {
          return json({
            sessions: [...devices]
              .filter(
                ([, d]) => !d.revoked && d.state.user?.id === state.user?.id,
              )
              .map(([id, d]) => ({
                id,
                createdAt: '2026-11-01T09:00:00.000Z',
                lastSeenAt: now(),
                browser: d.browser,
                os: d.os,
                current: id === state.deviceId,
              })),
          });
        }
        const rev = path.match(/^\/api\/auth\/sessions\/(\d+)$/);
        if (rev && method === 'DELETE') {
          assert.deepEqual(req.postDataJSON(), {
            csrfToken: 'csrf-' + state.user.id,
          });
          assert.ok(req.headers()['origin']);
          const d = devices.get(Number(rev[1]));
          if (!d || d.revoked) return json({ error: 'Session not found' }, 404);
          d.revoked = true;
          // That device's next request finds its session gone.
          d.state.expiredOnData = true;
          return route.fulfill({ status: 204 });
        }
        if (path === '/api/auth/import-guest-history') {
          const body = req.postDataJSON();
          assert.equal(body.consent, true);
          assert.equal(body.csrfToken, 'csrf-' + state.user.id);
          let imported = 0;
          for (const c of convs.values())
            if (c.owner === `guest:${state.guestId}`) {
              c.owner = owner;
              imported++;
            }
          return json({ imported });
        }
        if (path === '/api/translation/status')
          return json({ configured: true });
        if (path === '/api/translation/languages') return json(LANGS);
        if (path.startsWith('/api/conversations') && state.expiredOnData) {
          return json(
            {
              error: 'Your sign-in session has expired',
              code: 'session_expired',
            },
            401,
          );
        }
        const mine = () => [...convs.values()].filter((c) => c.owner === owner);
        if (path === '/api/conversations' && method === 'GET')
          return json(
            mine()
              .filter((c) => c.messages.length > 0)
              .map((c) => ({
                ...c.conv,
                messageCount: c.messages.length,
                lastMessage: c.messages.at(-1) ?? null,
              })),
          );
        if (path === '/api/conversations' && method === 'POST') {
          const id = this.add(owner, null);
          return json(convs.get(id).conv, 201);
        }
        if (path === '/api/conversations/stats')
          return json({
            totalConversations: mine().filter((c) => c.messages.length > 0)
              .length,
            totalMessages: mine().reduce(
              (total, c) => total + c.messages.length,
              0,
            ),
            topLanguagePairs: [],
          });
        const m = path.match(/^\/api\/conversations\/(\d+)$/);
        if (m && method === 'GET' && state.holdConversation) {
          // Simulates a slow network: the screen must not wait for this.
          await state.holdConversation;
        }
        if (m) {
          const c = convs.get(Number(m[1]));
          if (!c || c.owner !== owner)
            return json({ error: 'Conversation not found' }, 404);
          return json({ ...c.conv, messages: c.messages });
        }
        return json({ error: `unexpected ${method} ${path}` }, 500);
      });
    },
  };
}

let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
});
after(() => browser?.close());

async function newPage(server, state) {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
  });
  await server.attach(context, state);
  const page = await context.newPage();
  state.errors = [];
  page.on('pageerror', (e) => state.errors.push(e.message));
  return { context, page };
}

test('sign-in errors are explained and guests keep working when Google is unavailable', async () => {
  const server = createServer();
  const state = { guestId: 'g1', googleConfigured: false };
  const { context, page } = await newPage(server, state);
  try {
    for (const [code, text] of [
      ['cancelled', '로그인이 취소되었어요'],
      ['unconfigured', '아직 준비되지 않았어요'],
      ['provider', 'Google에 연결하지 못했어요'],
      ['invalid', '만료되었거나 확인할 수 없어요'],
    ]) {
      await page.goto(`${baseURL}/account?auth_error=${code}`);
      const alert = page.getByTestId('alert-auth-error');
      await alert.waitFor();
      assert.match(await alert.innerText(), new RegExp(text));
      assert.equal(await alert.getAttribute('role'), 'alert');
      // The error code is removed from the address bar so refresh doesn't repeat it.
      assert.doesNotMatch(page.url(), /auth_error/);
    }
    await page.getByTestId('text-google-unconfigured').waitFor();
    assert.equal(await page.getByTestId('link-google-sign-in').count(), 0);
    // The translator still starts as a guest.
    await page.goto(baseURL);
    await page.getByTestId('button-keyboard-bottom').waitFor();
    // Account and history links are in the menu behind the divider's handle.
    await page.getByTestId('button-menu').click();
    assert.equal(
      await page.getByTestId('link-account').getAttribute('aria-label'),
      '계정: 게스트로 사용 중',
    );
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});

test('account history follows the account across devices and survives refresh', async () => {
  const server = createServer();
  const phone = { guestId: 'phone', user: ALICE };
  const tablet = { guestId: 'tablet', user: ALICE };
  const a = await newPage(server, phone);
  const b = await newPage(server, tablet);
  try {
    server.add('user:7', '앨리스의 계정 대화', '안녕하세요');
    await a.page.goto(`${baseURL}/account`);
    assert.equal(
      await a.page.getByTestId('text-account-name').innerText(),
      'Alice',
    );
    await a.page.goto(`${baseURL}/history`);
    await a.page.getByText('앨리스의 계정 대화').waitFor();
    assert.match(
      await a.page.getByTestId('text-history-owner').innerText(),
      /alice@example.com 계정/,
    );
    await a.page.reload();
    await a.page.getByText('앨리스의 계정 대화').waitFor();

    await b.page.goto(`${baseURL}/history`);
    await b.page.getByText('앨리스의 계정 대화').waitFor();
    assert.deepEqual([...phone.errors, ...tablet.errors], []);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("a new visitor's first conversation comes with the session answer, and other pages create nothing", async () => {
  const server = createServer();
  for (const path of ['/history', '/account']) {
    const state = { guestId: `fresh${path.replace('/', '-')}` };
    const { context, page } = await newPage(server, state);
    try {
      await page.goto(`${baseURL}${path}`);
      await page.waitForFunction(
        () => !document.querySelector('[role="status"]'),
      );
      await page.waitForLoadState('networkidle');
      assert.ok(!state.calls.includes('POST /api/auth/session'), path);
      assert.ok(!state.calls.includes('POST /api/conversations'), path);
      assert.deepEqual(state.errors, []);
    } finally {
      await context.close();
    }
  }

  const state = { guestId: 'fresh' };
  const { context, page } = await newPage(server, state);
  let release = () => {};
  try {
    // Hold every separate conversation request: the screen must still
    // appear, so the conversation came with the session answer.
    state.holdConversation = new Promise((r) => (release = r));
    await page.goto(baseURL);
    await page
      .getByTestId('button-keyboard-bottom')
      .waitFor({ timeout: 5_000 });
    assert.deepEqual(
      state.calls.filter((c) => c.includes('/api/auth/session')),
      ['POST /api/auth/session'],
    );
    assert.ok(!state.calls.includes('POST /api/conversations'));
    const remembered = await page.evaluate(() =>
      localStorage.getItem('maju.activeConversationId'),
    );
    assert.ok(Number(remembered) > 0);
    // A reload reuses it through the ordinary lookup.
    release();
    state.calls.length = 0;
    state.sessionUrls.length = 0;
    await page.reload();
    await page.getByTestId('button-keyboard-bottom').waitFor();
    assert.deepEqual(state.sessionUrls, [`?conversationId=${remembered}`]);
    assert.ok(!state.calls.includes('POST /api/auth/session'));
    assert.ok(!state.calls.includes('POST /api/conversations'));
    assert.deepEqual(state.errors, []);
  } finally {
    release();
    await context.close();
  }
});

test('a returning visitor sees the remembered conversation from the session answer alone', async () => {
  const server = createServer();
  const state = { guestId: 'returning' };
  const { context, page } = await newPage(server, state);
  let release = () => {};
  try {
    const id = server.add('guest:returning', null, '다시 만나서 반가워요');
    await page.goto(baseURL);
    await page.getByTestId('button-keyboard-bottom').waitFor();
    await page.evaluate((id) => {
      localStorage.setItem('maju.activeConversationId', String(id));
    }, id);
    // Hold every separate conversation request: the screen must still show
    // the remembered conversation, so it came with the session answer.
    state.holdConversation = new Promise((r) => (release = r));
    state.calls.length = 0;
    state.sessionUrls.length = 0;
    await page.reload();
    await page
      .getByText('다시 만나서 반가워요')
      .first()
      .waitFor({ timeout: 5_000 });
    assert.deepEqual(state.sessionUrls, [`?conversationId=${id}`]);
    assert.ok(!state.calls.includes('POST /api/conversations'));
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
      String(id),
    );
    assert.deepEqual(state.errors, []);
  } finally {
    release();
    await context.close();
  }
});

test('a remembered conversation is discarded when the confirmed identity differs from the stored one', async () => {
  const server = createServer();
  // This browser last ran as a guest, but its cookie now belongs to Alice
  // (signed in from another tab while this one was closed).
  const state = { guestId: 'switched' };
  const { context, page } = await newPage(server, state);
  try {
    const aliceConv = server.add('user:7', null, '앨리스만 보는 대화');
    await page.goto(baseURL);
    await page.getByTestId('button-keyboard-bottom').waitFor();
    await page.evaluate((id) => {
      localStorage.setItem('maju.activeConversationId', String(id));
    }, aliceConv);
    state.user = ALICE;
    state.calls.length = 0;
    await page.reload();
    await page.getByTestId('button-keyboard-bottom').waitFor();
    // The server returned the conversation (Alice owns it), but it was
    // remembered under another identity, so the page starts a new one.
    assert.ok(state.calls.includes('POST /api/conversations'));
    assert.equal(await page.getByText('앨리스만 보는 대화').count(), 0);
    assert.notEqual(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
      String(aliceConv),
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem('maju.identity')),
      'user:7',
    );
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});

test('signing out clears account screens, cached history, drafts and remembered conversation', async () => {
  const server = createServer();
  const state = { guestId: 'shared', user: ALICE };
  server.add('user:7', '계정 전용 비밀 대화', '비밀');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(baseURL);
    await page.getByTestId('button-keyboard-bottom').click();
    const draft = page.getByTestId('input-draft-bottom');
    await draft.fill('계정 사용자의 초안');
    const accountConv = await page.evaluate(() =>
      localStorage.getItem('maju.activeConversationId'),
    );
    assert.ok(accountConv);
    await page.getByTestId('button-menu').click();
    await page.getByTestId('link-history').click();
    await page.getByText('계정 전용 비밀 대화').waitFor();
    await page.goto(`${baseURL}/account`);
    await page.getByTestId('button-sign-out').click();
    await page.getByTestId('text-guest-status').waitFor();
    assert.ok(state.calls.includes('POST /api/auth/logout'));
    assert.notEqual(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
      accountConv,
    );
    // Client-side navigation: cached account history must not reappear.
    await page.getByTestId('link-back').click();
    await page.getByTestId('button-keyboard-bottom').waitFor();
    assert.equal(await page.getByTestId('input-draft-bottom').inputValue(), '');
    await page.getByTestId('button-menu').click();
    await page.getByTestId('link-history').click();
    await page.getByTestId('text-history-owner').waitFor();
    await page.getByText('아직 마주 앉은 기록이 없어요').waitFor();
    assert.equal(await page.getByTestId(/^card-conversation-/).count(), 0);
    assert.equal(await page.getByText('계정 전용 비밀 대화').count(), 0);
    assert.match(
      await page.getByTestId('text-history-owner').innerText(),
      /게스트/,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});

test('an expired session resets to guest with a notice instead of showing stale account data', async () => {
  const server = createServer();
  const state = { guestId: 'g-exp', user: ALICE };
  server.add('user:7', '만료 전 계정 대화', '내용');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/account`);
    await page.getByTestId('text-account-name').waitFor();
    state.expiredOnData = true;
    await page.getByRole('link', { name: '계정 기록 보기' }).click();
    // Exact text: the toast's screen-reader announcement repeats the title
    // inside a longer text.
    await page.getByText('로그인이 만료되었어요', { exact: true }).waitFor();
    await page.getByTestId('text-history-owner').waitFor();
    assert.match(
      await page.getByTestId('text-history-owner').innerText(),
      /게스트/,
    );
    assert.equal(await page.getByText('만료 전 계정 대화').count(), 0);
  } finally {
    await context.close();
  }
});

test('guest history is imported only after explicit consent', async () => {
  const server = createServer();
  const state = { guestId: 'g-imp', user: ALICE };
  server.add('guest:g-imp', '로그인 전 게스트 대화', '게스트');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/account`);
    const section = page.getByTestId('section-import');
    await section.waitFor();
    assert.match(
      await section.innerText(),
      /다른 사람의\s*대화가 섞여 있을 수 있어요/,
    );
    assert.ok(!state.calls.includes('POST /api/auth/import-guest-history'));
    const button = page.getByTestId('button-import');
    assert.equal(await button.isDisabled(), true);
    await page.getByLabel('이 대화들이 내 대화이며').check();
    await button.click();
    await page
      .getByText('대화 1개를 계정으로 가져왔어요', { exact: true })
      .waitFor();
    await section.waitFor({ state: 'detached' });
    await page.goto(`${baseURL}/history`);
    await page.getByText('로그인 전 게스트 대화').waitFor();
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});

test('signing out in one tab resets the other tab', async () => {
  const server = createServer();
  const state = { guestId: 'tabs', user: ALICE };
  server.add('user:7', '탭 공유 계정 대화', '내용');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/history`);
    await page.getByText('탭 공유 계정 대화').waitFor();
    const other = await context.newPage();
    await other.goto(`${baseURL}/account`);
    await other.getByTestId('button-sign-out').click();
    await other.getByTestId('text-guest-status').waitFor();
    await page.getByText('탭 공유 계정 대화').waitFor({ state: 'detached' });
    assert.match(
      await page.getByTestId('text-history-owner').innerText(),
      /게스트/,
    );
  } finally {
    await context.close();
  }
});

test('a failed session lookup never shows the browser as a guest or loads owned data', async () => {
  const server = createServer();
  const state = { guestId: 'g-down', user: ALICE, sessionDown: true };
  server.add('user:7', '확인 전 숨겨야 할 계정 대화', '내용');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/history`);
    await page.getByTestId('alert-identity-unknown').waitFor();
    assert.equal(
      await page.getByText('확인 전 숨겨야 할 계정 대화').count(),
      0,
    );
    assert.equal(await page.getByText('게스트').count(), 0);
    assert.ok(!state.calls.some((c) => c.includes('/api/conversations')));
    state.sessionDown = false;
    await page.getByTestId('button-identity-retry').click();
    await page.getByText('확인 전 숨겨야 할 계정 대화').waitFor();
    assert.match(
      await page.getByTestId('text-history-owner').innerText(),
      /alice@example.com 계정/,
    );
  } finally {
    await context.close();
  }
});

test('an offline first-time visitor is told the app could not connect, not about sign-in (issue #15)', async () => {
  const server = createServer();
  const state = { guestId: 'g-first-offline', sessionDown: true };
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/`);
    const alert = page.getByTestId('alert-identity-unknown');
    await alert.waitFor();
    const text = await alert.innerText();
    assert.match(text, /연결하지 못했어요/);
    assert.match(text, /인터넷 연결을 확인한 뒤 다시 시도해 주세요/);
    assert.doesNotMatch(text, /로그인|대화 기록/);
    state.sessionDown = false;
    await page.getByTestId('button-identity-retry').click();
    await page.getByTestId('button-keyboard-bottom').waitFor();
  } finally {
    await context.close();
  }
});

test('a visitor whose identity is known still hears why history is held back (issue #15)', async () => {
  const server = createServer();
  const state = { guestId: 'g-known-offline', sessionDown: true };
  const { context, page } = await newPage(server, state);
  try {
    await context.addInitScript(() =>
      localStorage.setItem('maju.identity', 'user:7'),
    );
    await page.goto(`${baseURL}/history`);
    const alert = page.getByTestId('alert-identity-unknown');
    await alert.waitFor();
    const text = await alert.innerText();
    assert.match(text, /로그인 상태를 확인하지 못했어요/);
    assert.match(text, /확인되기 전에는 대화 기록을 보여 주지 않아요/);
  } finally {
    await context.close();
  }
});

test('a successful sign-out clears account data even if the follow-up session check fails', async () => {
  const server = createServer();
  const state = { guestId: 'g-flaky', user: ALICE };
  server.add('user:7', '로그아웃 후 사라질 계정 대화', '내용');
  const { context, page } = await newPage(server, state);
  try {
    await page.goto(`${baseURL}/history`);
    await page.getByText('로그아웃 후 사라질 계정 대화').waitFor();
    const other = await context.newPage();
    await other.goto(`${baseURL}/account`);
    await other.getByTestId('text-account-name').waitFor();
    // From here on the network is flaky for session checks.
    await context.route('**/api/auth/logout', async (route) => {
      state.sessionDown = true;
      await route.fallback();
    });
    await other.getByTestId('button-sign-out').click();
    await other.getByTestId('text-guest-status').waitFor();
    assert.equal(state.user, null);
    // Cached account history is gone in this tab too.
    await other.getByTestId('link-back').click();
    await other.getByTestId('button-menu').click();
    await other.getByTestId('link-history').click();
    await other.getByTestId('text-history-owner').waitFor();
    assert.equal(
      await other.getByText('로그아웃 후 사라질 계정 대화').count(),
      0,
    );
    // The other tab drops the account screen rather than keeping stale data.
    await page
      .getByText('로그아웃 후 사라질 계정 대화')
      .waitFor({ state: 'detached' });
    await page.getByTestId('alert-identity-unknown').waitFor();
    state.sessionDown = false;
    await page.getByTestId('button-identity-retry').click();
    assert.match(
      await page.getByTestId('text-history-owner').innerText(),
      /게스트/,
    );
  } finally {
    await context.close();
  }
});

test('the device list marks this device and signs out only the chosen other device', async () => {
  const server = createServer();
  const laptop = { guestId: 'laptop', user: ALICE };
  const phone = { guestId: 'lost-phone', user: ALICE };
  const tablet = { guestId: 'tablet2', user: ALICE };
  server.signInDevice(laptop, 'Mac', 'Safari');
  const phoneId = server.signInDevice(phone, 'Android', 'Chrome');
  const tabletId = server.signInDevice(tablet, 'iPad', 'Safari');
  server.add('user:7', '분실 기기에서 보던 대화', '내용');
  const a = await newPage(server, laptop);
  const b = await newPage(server, phone);
  try {
    await b.page.goto(`${baseURL}/history`);
    await b.page.getByText('분실 기기에서 보던 대화').waitFor();

    await a.page.goto(`${baseURL}/account`);
    const list = a.page.getByTestId('list-devices');
    await list.waitFor();
    assert.equal(await list.locator('li').count(), 3);
    const mine = a.page.getByTestId(`row-device-${laptop.deviceId}`);
    assert.match(await mine.innerText(), /Mac의 Safari/);
    assert.equal(await mine.getByTestId('badge-this-device').count(), 1);
    assert.equal(
      await a.page.getByTestId(`button-revoke-${laptop.deviceId}`).count(),
      0,
    );
    assert.match(
      await a.page.getByTestId(`row-device-${phoneId}`).innerText(),
      /Android의 Chrome/,
    );

    await a.page.getByTestId(`button-revoke-${phoneId}`).click();
    await a.page.getByTestId(`button-revoke-confirm-${phoneId}`).click();
    await a.page
      .getByTestId(`row-device-${phoneId}`)
      .waitFor({ state: 'detached' });
    assert.equal(await list.locator('li').count(), 2);
    assert.equal(server.devices.get(tabletId).revoked, false);
    // This device stays signed in.
    assert.equal(
      await a.page.getByTestId('text-account-name').innerText(),
      'Alice',
    );

    // The revoked phone resets to guest on its next request.
    await b.page.goto(`${baseURL}/history`);
    assert.match(
      await b.page.getByTestId('text-history-owner').innerText(),
      /게스트/,
    );
    assert.equal(await b.page.getByText('분실 기기에서 보던 대화').count(), 0);
    assert.deepEqual([...laptop.errors, ...phone.errors], []);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
