import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';

/**
 * The speaker checks a back-translation before sending (issue #7), and
 * dictation does not fight with typing or with the other side (issue #9).
 * The API and the browser's SpeechRecognition are replaced with fakes.
 */

const baseURL =
  process.env.TEST_BASE_URL ||
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : 'http://127.0.0.1:80');

const languages = [
  {
    code: 'EN-US',
    nativeName: 'English (US)',
    name: 'English',
    speechLocale: 'en-US',
  },
  { code: 'KO', nativeName: '한국어', name: 'Korean', speechLocale: 'ko-KR' },
  // Languages with UI labels, for layout checks with longer labels.
  { code: 'DE', nativeName: 'Deutsch', name: 'German', speechLocale: 'de-DE' },
  { code: 'FR', nativeName: 'Français', name: 'French', speechLocale: 'fr-FR' },
  { code: 'ES', nativeName: 'Español', name: 'Spanish', speechLocale: 'es-ES' },
  { code: 'JA', nativeName: '日本語', name: 'Japanese', speechLocale: 'ja-JP' },
  {
    code: 'ZH-HANS',
    nativeName: '简体中文',
    name: 'Chinese',
    speechLocale: 'zh-CN',
  },
  {
    code: 'ZH-HANT',
    nativeName: '繁體中文',
    name: 'Chinese (Traditional)',
    speechLocale: 'zh-TW',
  },
  { code: 'AR', nativeName: 'العربية', name: 'Arabic', speechLocale: 'ar-SA' },
  // Unknown codes deliberately exercise the English-label safety fallback.
  { code: 'XX', nativeName: 'Unknown', name: 'Unknown', speechLocale: 'en-US' },
  {
    code: 'IT',
    nativeName: 'Italiano',
    name: 'Italian',
    speechLocale: 'it-IT',
  },
];

/**
 * `failures` lists HTTP statuses returned, in order, before the API answers
 * normally: `check` for /api/translate/check, `save` for saving a message.
 * `micError` makes the fake recognizer fail with that error code on start;
 * `'throw'` makes start() itself throw. `messages` are already in the
 * conversation; saved messages are added to it.
 */
async function openApp({
  failures = {},
  micError = null,
  messages = [],
  viewport = { width: 402, height: 874 },
  topLang = 'EN-US',
} = {}) {
  const pending = {
    check: [...(failures.check ?? [])],
    save: [...(failures.save ?? [])],
  };
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = { checks: [], sent: [], conversationId: 123 };

  await page.addInitScript((micErrorCode) => {
    localStorage.setItem('maju.activeConversationId', '123');
    const recs = [];
    class FakeRecognition {
      constructor() {
        recs.push(this);
      }
      start() {
        if (micErrorCode === 'throw') throw new Error('InvalidStateError');
        if (micErrorCode) {
          setTimeout(() => {
            this.onerror && this.onerror({ error: micErrorCode });
            this.onend && this.onend();
          }, 0);
          return;
        }
        this.running = true;
      }
      stop() {
        if (!this.running) return;
        this.running = false;
        setTimeout(() => this.onend && this.onend(), 0);
      }
      abort() {
        this.stop();
      }
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
    // Delivers a speech result from the most recently created recognizer,
    // also after it was stopped (browsers can send a late final result).
    window.__speak = (text) => {
      const rec = recs[recs.length - 1];
      rec.onresult({ results: [[{ transcript: text }]] });
    };
  }, micError);

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (path === '/api/translate/check' && method === 'POST') {
      const body = req.postDataJSON();
      state.checks.push(body);
      const status = pending.check.shift();
      if (status === 'transport') {
        await route.abort('connectionfailed');
        return;
      }
      if (status) {
        await route.fulfill({
          status,
          headers: status === 429 ? { 'Retry-After': '60' } : {},
          json: { error: 'failed' },
        });
        return;
      }
      await route.fulfill({
        json: {
          translatedText: `EN(${body.text})`,
          backTranslatedText: `KO(${body.text})`,
          detectedSourceLang: body.sourceLang,
        },
      });
      return;
    }
    if (
      /^\/api\/conversations\/(?:123|124)\/messages$/.test(path) &&
      method === 'POST'
    ) {
      const body = req.postDataJSON();
      const status = pending.save.shift();
      if (status) {
        state.failedSaves = (state.failedSaves ?? 0) + 1;
        await route.fulfill({ status, json: { error: 'failed' } });
        return;
      }
      state.sent.push(body);
      await route.fulfill({
        status: 201,
        json: {
          id: 100 + state.sent.length,
          conversationId: state.conversationId,
          ...body,
          createdAt: '2026-12-05T10:00:00Z',
        },
      });
      return;
    }
    if (path === '/api/conversations' && method === 'POST') {
      state.conversationId = 124;
      state.sent = [];
      await route.fulfill({
        status: 201,
        json: {
          id: 124,
          title: null,
          ...req.postDataJSON(),
          createdAt: '2026-12-05T10:00:00Z',
          updatedAt: '2026-12-05T10:00:00Z',
        },
      });
      return;
    }
    if (path === '/api/conversations/123' && method === 'PATCH') {
      // Changing a side's language updates the conversation.
      const body = req.postDataJSON();
      if (body.topLang) topLang = body.topLang;
      if (body.bottomLang) state.bottomLang = body.bottomLang;
      await route.fulfill({ json: {} });
      return;
    }
    const responses = {
      '/api/auth/session': {
        authenticated: false,
        googleConfigured: true,
        expired: false,
        user: null,
        csrfToken: null,
        guestConversationCount: 0,
      },
      '/api/translation/status': { configured: true },
      '/api/translation/languages': languages,
      [`/api/conversations/${state.conversationId}`]: {
        id: state.conversationId,
        title: null,
        topLang,
        bottomLang: state.bottomLang ?? 'KO',
        createdAt: '2026-12-05T09:00:00Z',
        updatedAt: '2026-12-05T09:00:00Z',
        messages: [
          ...messages,
          ...state.sent.map((m, i) => ({
            id: 101 + i,
            conversationId: state.conversationId,
            ...m,
            createdAt: '2026-12-05T10:00:00Z',
          })),
        ],
      },
    };
    assert.ok(path in responses, `unexpected API call: ${method} ${path}`);
    await route.fulfill({ json: responses[path] });
  });

  await page.goto(baseURL);
  await page.getByTestId('button-keyboard-bottom').waitFor();
  return { browser, page, state, errors };
}

/** Opens the keyboard on `side` when the field is closed, and types `text`. */
async function typeDraft(page, side, text) {
  const field = page.getByTestId(`input-draft-${side}`);
  if (!(await field.isVisible()))
    await page.getByTestId(`button-keyboard-${side}`).click();
  await field.fill(text);
}

test('send confirmation waits for saving, expires, and never blocks the next draft', async () => {
  const { browser, page, state, errors } = await openApp();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/conversations/123/messages', async (route) => {
    await gate;
    await route.fallback();
  });
  try {
    await typeDraft(page, 'bottom', '첫 메시지');
    await page.getByTestId('button-check-bottom').click();
    const saving = page.waitForRequest('**/api/conversations/123/messages');
    await page.getByTestId('button-approve-bottom').click();
    await saving;
    const notice = page.getByTestId('text-sent-bottom');
    assert.equal(await notice.textContent(), '');
    release();
    await waitForDraft(page, 'bottom', '');
    assert.equal(await notice.textContent(), '보냈어요');
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await notice.getAttribute('lang'), 'ko');
    assert.equal(await notice.getAttribute('aria-atomic'), 'true');
    assert.equal(await page.getByTestId('text-sent-top').textContent(), '');
    await typeDraft(page, 'bottom', '다음 메시지');
    assert.equal(await notice.textContent(), '');
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').click();
    await waitForDraft(page, 'bottom', '');
    assert.equal(await notice.textContent(), '보냈어요');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="text-sent-bottom"]')
          .textContent === '',
      null,
      { timeout: 6000 },
    );
    assert.equal(state.sent.length, 2);
    assert.deepEqual(errors, []);
  } finally {
    release();
    await browser.close();
  }
});

test('a late save does not clear or confirm a newer draft', async () => {
  const { browser, page } = await openApp();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/conversations/123/messages', async (route) => {
    await gate;
    await route.fallback();
  });
  try {
    await typeDraft(page, 'bottom', 'old draft');
    await page.getByTestId('button-check-bottom').click();
    const saving = page.waitForRequest('**/api/conversations/123/messages');
    await page.getByTestId('button-approve-bottom').click();
    await saving;
    await page.getByTestId('input-draft-bottom').fill('new draft');
    const response = page.waitForResponse('**/api/conversations/123/messages');
    release();
    await response;
    await page.getByTestId('button-check-bottom').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('input-draft-bottom').inputValue(),
      'new draft',
    );
    assert.equal(await page.getByTestId('text-sent-bottom').textContent(), '');
  } finally {
    release();
    await browser.close();
  }
});

test('home metadata restores the check-then-send flow after client navigation', async () => {
  const { browser, page } = await openApp();
  try {
    const original = await page
      .locator('meta[name="description"]')
      .getAttribute('content');
    const go = (path) =>
      page.evaluate((url) => {
        history.pushState(null, '', url);
        dispatchEvent(new PopStateEvent('popstate'));
      }, path);
    await go('/not-found');
    await page.getByText('404 Page Not Found').waitFor();
    assert.equal(await page.locator('meta[property="og:title"]').count(), 0);
    await go('/');
    await page.getByTestId('half-bottom').waitFor();
    assert.match(await page.title(), /뜻을 확인하고 보내는/);
    for (const selector of [
      'meta[name="description"]',
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
    ]) {
      assert.equal(
        await page.locator(selector).getAttribute('content'),
        original,
      );
    }
    const schema = JSON.parse(
      await page.locator('script[type="application/ld+json"]').textContent(),
    );
    assert.match(schema.description, /다시 번역된 뜻을 확인/);
    assert.doesNotMatch(original, /실시간/);
  } finally {
    await browser.close();
  }
});

test('a late successful save cannot confirm delivery after an identity change', async () => {
  const { browser, page } = await openApp();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/conversations/123/messages', async (route) => {
    await gate;
    await route.fallback();
  });
  try {
    await typeDraft(page, 'bottom', 'private old draft');
    await page.getByTestId('button-check-bottom').click();
    const saving = page.waitForRequest('**/api/conversations/123/messages');
    await page.getByTestId('button-approve-bottom').click();
    await saving;
    await page.route('**/api/auth/session*', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          googleConfigured: true,
          expired: false,
          user: {
            id: 999,
            name: 'Test account',
            email: 'test@example.invalid',
          },
          csrfToken: 'test-csrf',
          guestConversationCount: 0,
        },
      }),
    );
    await page.evaluate(() =>
      dispatchEvent(
        new StorageEvent('storage', {
          key: 'maju.identity',
          newValue: 'user:999',
        }),
      ),
    );
    await page.waitForFunction(
      () => localStorage.getItem('maju.identity') !== 'guest',
    );
    await page.getByTestId('half-bottom').waitFor();
    const response = page.waitForResponse('**/api/conversations/123/messages');
    release();
    await response;
    await page.getByTestId('button-keyboard-bottom').click();
    await page.getByTestId('input-draft-bottom').fill('new account draft');
    assert.equal(await page.getByTestId('text-sent-bottom').textContent(), '');
    assert.equal(await page.getByTestId('text-sent-top').textContent(), '');
    assert.equal(
      await page.getByTestId('input-draft-bottom').inputValue(),
      'new account draft',
    );
  } finally {
    release();
    await browser.close();
  }
});

test('full-conversation continuation confirms only a successful save and retries without retranslating', async () => {
  const { browser, page, state, errors } = await openApp({
    failures: { save: [409, 500] },
  });
  try {
    await typeDraft(page, 'bottom', '이어 보내기');
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').click();
    await page.getByTestId('alert-full-bottom').waitFor();
    assert.equal(await page.getByTestId('text-sent-bottom').textContent(), '');
    await page.getByTestId('button-send-new-conversation-bottom').click();
    await page.getByTestId('alert-error-bottom').waitFor();
    assert.equal(await page.getByTestId('text-sent-bottom').textContent(), '');
    assert.equal(
      await page.getByTestId('input-draft-bottom').inputValue(),
      '이어 보내기',
    );
    await page.getByTestId('button-retry-bottom').click();
    await waitForDraft(page, 'bottom', '');
    assert.equal(
      await page.getByTestId('text-sent-bottom').textContent(),
      '보냈어요',
    );
    assert.equal(state.checks.length, 1);
    assert.equal(state.sent.length, 1);
    assert.equal(state.conversationId, 124);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

for (const [topLang, sent, uiLang] of [
  ['EN-US', 'Message sent', 'en'],
  ['IT', 'Messaggio inviato', 'it'],
  ['JA', '送信しました', 'ja'],
  ['ZH-HANS', '已发送', 'zh-Hans'],
  ['ES', 'Mensaje enviado', 'es'],
  ['FR', 'Message envoyé', 'fr'],
  ['DE', 'Nachricht gesendet', 'de'],
  ['ZH-HANT', '已傳送', 'zh-Hant'],
  ['AR', 'تم إرسال الرسالة', 'ar'],
  ['XX', 'Message sent', 'en'],
]) {
  test(`sender feedback follows ${topLang} labels and top orientation`, async () => {
    const { browser, page } = await openApp({ topLang });
    try {
      await speakDraft(page, 'top', 'hello');
      await page.getByTestId('button-approve-top').click();
      const notice = page.getByTestId('text-sent-top');
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="text-sent-top"]')?.textContent,
      );
      assert.equal(await notice.textContent(), sent);
      assert.equal(await notice.getAttribute('lang'), uiLang);
      assert.equal(
        await notice.evaluate(
          (el) => getComputedStyle(el.closest('section')).rotate,
        ),
        '180deg',
      );
      assert.equal(
        await page.getByTestId('text-sent-bottom').textContent(),
        '',
      );
      await page
        .getByTestId('select-lang-top')
        .selectOption(topLang === 'EN-US' ? 'JA' : 'EN-US');
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="text-sent-top"]')
            ?.textContent === '',
      );
      assert.equal(await notice.textContent(), '');
    } finally {
      await browser.close();
    }
  });
}

for (const failure of ['transport', 500, 502, 503]) {
  test(`translation failure ${failure} preserves the draft and distinguishes connection from service failure`, async () => {
    const { browser, page, state } = await openApp({
      failures: { check: [failure] },
    });
    try {
      await speakDraft(page, 'top', 'hello');
      const alert = page.getByTestId('alert-error-top');
      await alert.waitFor();
      assert.equal(
        await alert.getAttribute('data-error'),
        failure === 'transport'
          ? 'connection'
          : failure === 503
            ? 'key'
            : 'fail',
      );
      assert.match(
        await alert.textContent(),
        failure === 'transport'
          ? /reach.*connection/i
          : failure === 503
            ? /key/i
            : /service had a problem/i,
      );
      assert.equal(
        await page.getByTestId('text-draft-top').textContent(),
        'hello',
      );
      if (failure !== 503) {
        await page.getByTestId('button-retry-top').click();
        await page.getByTestId('text-back-translation-top').waitFor();
        assert.equal(state.checks.length, 2);
        await page.getByTestId('button-approve-top').click();
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="text-sent-top"]')
              ?.textContent,
        );
        assert.equal(state.sent.length, 1);
      }
    } finally {
      await browser.close();
    }
  });
}

/** Dictates `text` on `side` and stops the microphone, which checks it. */
async function speakDraft(page, side, text) {
  await page.getByTestId(`button-mic-${side}`).click();
  await page.evaluate((t) => window.__speak(t), text);
  await page.getByTestId(`button-mic-${side}`).click();
}

/** Waits until the draft of `side` shows `value` (React renders asynchronously). */
function waitForDraft(page, side, value) {
  return page.waitForFunction(
    ([s, v]) =>
      document.querySelector(`[data-testid="input-draft-${s}"]`)?.value === v,
    [side, value],
  );
}

test('a typed draft is translated only when checked, and the checked text is sent', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    await page.getByTestId('button-keyboard-bottom').click();
    const input = page.getByTestId('input-draft-bottom');
    await input.fill('차 좀 빼 주세요');
    // No live translation while typing.
    await page.waitForTimeout(800);
    assert.equal(state.checks.length, 0);
    const notice = page.getByTestId('machine-translation-notice-bottom');
    assert.equal(await notice.count(), 0);

    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('text-back-translation-bottom').waitFor();
    assert.equal(
      await page.getByTestId('text-back-translation-bottom').textContent(),
      'KO(차 좀 빼 주세요)',
    );
    // The back-translation is machine output too.
    assert.ok(await notice.isVisible());
    assert.deepEqual(state.checks, [
      { text: '차 좀 빼 주세요', sourceLang: 'KO', targetLang: 'EN-US' },
    ]);

    // Editing makes the check stale: the button asks for a new check.
    await input.fill('차 좀 옮겨 주세요');
    await page.getByTestId('button-check-bottom').waitFor();
    assert.equal(await page.getByTestId('button-approve-bottom').count(), 0);
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').click();

    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="input-draft-bottom"]').value ===
        '',
    );
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].originalText, '차 좀 옮겨 주세요');
    assert.equal(state.sent[0].translatedText, 'EN(차 좀 옮겨 주세요)');
    assert.equal(state.checks.length, 2);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('stopping the microphone checks the dictated draft once', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    await page.getByTestId('button-mic-bottom').click();
    await page.evaluate(() => window.__speak('가방 좀 들어 주세요'));
    await waitForDraft(page, 'bottom', '가방 좀 들어 주세요');
    await page.getByTestId('button-mic-bottom').click();
    await page.getByTestId('text-back-translation-bottom').waitFor();
    assert.equal(state.checks.length, 1);
    await page.getByTestId('button-approve-bottom').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="input-draft-bottom"]').value ===
        '',
    );
    assert.equal(state.sent[0].translatedText, 'EN(가방 좀 들어 주세요)');
    // Sending does not trigger another check.
    assert.equal(state.checks.length, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('opening the keyboard while listening stops dictation and ignores late speech results', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    const mic = page.getByTestId('button-mic-bottom');
    await mic.click();
    await page.evaluate(() => window.__speak('안녕하세'));
    await waitForDraft(page, 'bottom', '안녕하세');
    // Opening the keyboard stops dictation; the dictated text is kept.
    await page.getByTestId('button-keyboard-bottom').click();
    assert.equal(await mic.getAttribute('aria-label'), '말하기');
    const input = page.getByTestId('input-draft-bottom');
    assert.equal(await input.inputValue(), '안녕하세');
    await input.fill('안녕하세요, 반갑습니다');
    await page.evaluate(() => window.__speak('안녕하세요 늦은 결과'));
    // Editing by hand stops dictation without an automatic check.
    await page.waitForTimeout(300);
    assert.equal(await input.inputValue(), '안녕하세요, 반갑습니다');
    assert.equal(state.checks.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('clearing while listening is not refilled by a late speech result', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    await page.getByTestId('button-mic-bottom').click();
    await page.evaluate(() => window.__speak('지울 말'));
    await waitForDraft(page, 'bottom', '지울 말');
    await page.getByTestId('button-clear-bottom').click();
    await waitForDraft(page, 'bottom', '');
    await page.evaluate(() => window.__speak('지울 말 늦게'));
    await page.waitForTimeout(300);
    assert.equal(await page.getByTestId('input-draft-bottom').inputValue(), '');
    assert.equal(state.checks.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('a side whose microphone was taken by the other side is told why', async () => {
  const { browser, page, errors } = await openApp();
  try {
    await page.getByTestId('button-mic-bottom').click();
    await page.getByTestId('button-mic-top').click();
    const notice = page.getByTestId('text-mic-taken-over-bottom');
    await notice.waitFor();
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await page.getByTestId('text-mic-taken-over-top').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("a blocked microphone is explained in that side's language", async () => {
  const { browser, page, errors } = await openApp({ micError: 'not-allowed' });
  try {
    // The top side speaks English, the bottom side Korean.
    await page.getByTestId('button-mic-top').click();
    const top = page.getByTestId('text-mic-blocked-top');
    await top.waitFor();
    assert.equal(await top.getAttribute('role'), 'alert');
    assert.match(await top.textContent(), /microphone is blocked.*type/i);
    assert.equal(
      await top.evaluate((el) => el.closest('[lang]').getAttribute('lang')),
      'en',
    );
    assert.equal(await page.getByTestId('text-mic-blocked-bottom').count(), 0);
    // Typing still works.
    // The top side has no keyboard, except when it cannot speak.
    await typeDraft(page, 'top', 'Hello');
    await page.getByTestId('button-check-top').click();
    await page.getByTestId('text-back-translation-top').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

/** Waits until the bottom (Korean) microphone button offers to speak again. */
function waitForMicIdle(page, side) {
  return page.waitForFunction(
    (s) =>
      document
        .querySelector(`[data-testid="button-mic-${s}"]`)
        ?.getAttribute('aria-label') === '말하기',
    side,
  );
}

for (const micError of ['network', 'audio-capture', 'throw']) {
  test(`a voice input failure (${micError}) is explained in that side's language (issue #14)`, async () => {
    const { browser, page, errors } = await openApp({ micError });
    try {
      await page.getByTestId('button-mic-bottom').click();
      const notice = page.getByTestId('text-mic-failed-bottom');
      await notice.waitFor();
      assert.equal(await notice.getAttribute('role'), 'alert');
      assert.match(await notice.textContent(), /음성 입력에 문제가 생겼어요/);
      assert.equal(
        await notice.evaluate((el) =>
          el.closest('[lang]').getAttribute('lang'),
        ),
        'ko',
      );
      assert.equal(
        await page.getByTestId('text-mic-blocked-bottom').count(),
        0,
      );
      assert.equal(await page.getByTestId('text-mic-failed-top').count(), 0);
      // Listening ended: the button offers to speak again.
      await waitForMicIdle(page, 'bottom');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}

for (const micError of ['no-speech', 'aborted']) {
  test(`${micError} ends voice input without a failure notice (issue #14)`, async () => {
    const { browser, page, errors } = await openApp({ micError });
    try {
      await page.getByTestId('button-mic-bottom').click();
      await waitForMicIdle(page, 'bottom');
      await page.waitForTimeout(200);
      assert.equal(await page.getByTestId('text-mic-failed-bottom').count(), 0);
      assert.equal(
        await page.getByTestId('text-mic-blocked-bottom').count(),
        0,
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}

test('a rate-limited check asks to wait, without an immediate retry', async () => {
  const { browser, page, errors } = await openApp({
    failures: { check: [429] },
  });
  try {
    await speakDraft(page, 'top', 'Hello');
    const alert = page.getByTestId('alert-error-top');
    await alert.waitFor();
    assert.equal(await alert.getAttribute('data-error'), 'rate');
    assert.equal(await alert.getAttribute('lang'), 'en');
    assert.match(await alert.textContent(), /wait about a minute/);
    assert.equal(await page.getByTestId('button-retry-top').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("server errors and the retry button use the side's language", async () => {
  const { browser, page, state, errors } = await openApp({
    failures: { check: [500] },
  });
  try {
    await speakDraft(page, 'top', 'Hello');
    const alert = page.getByTestId('alert-error-top');
    await alert.waitFor();
    assert.equal(await alert.getAttribute('data-error'), 'fail');
    assert.equal(await alert.getAttribute('lang'), 'en');
    const retry = page.getByTestId('button-retry-top');
    assert.equal((await retry.textContent()).trim(), 'Try again');
    await retry.click();
    await page.getByTestId('text-back-translation-top').waitFor();
    assert.equal(state.checks.length, 2);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('retry after a failed save saves again instead of translating again', async () => {
  const { browser, page, state, errors } = await openApp({
    failures: { save: [500] },
  });
  try {
    await typeDraft(page, 'bottom', '안녕하세요');
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').click();
    const alert = page.getByTestId('alert-error-bottom');
    await alert.waitFor();
    assert.equal(await alert.getAttribute('data-error'), 'save');
    assert.equal(await alert.getAttribute('lang'), 'ko');
    assert.match(await alert.textContent(), /저장하지 못했어요/);
    assert.equal(await page.getByTestId('text-sent-bottom').textContent(), '');
    assert.equal(
      await page.getByTestId('input-draft-bottom').inputValue(),
      '안녕하세요',
    );
    await page.getByTestId('button-retry-bottom').click();
    await waitForDraft(page, 'bottom', '');
    assert.equal(state.failedSaves, 1);
    assert.equal(state.sent.length, 1);
    assert.equal(state.checks.length, 1);
    assert.equal(
      await page.getByTestId('text-sent-bottom').textContent(),
      '보냈어요',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('the conversation screen does not scroll the page to the product guide (issue #12)', async () => {
  const { browser, page, errors } = await openApp();
  try {
    // The public guide stays in the document below the app, so the page
    // would be taller than the viewport without the lock.
    assert.equal(await page.locator('#public-product').count(), 1);
    await page.mouse.move(200, 700);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    // Also catches a scrolling body or #root, which window.scrollY misses.
    const guideOutOfView = () =>
      page.evaluate(
        () =>
          document.getElementById('public-product').getBoundingClientRect()
            .top >= window.innerHeight,
      );
    assert.equal(await guideOutOfView(), true);
    // Focusing a guide link would scroll the page despite overflow hidden.
    await page.evaluate(() =>
      document.querySelector('#public-product a').focus(),
    );
    assert.equal(
      await page.evaluate(() =>
        document.activeElement?.closest('#public-product'),
      ),
      null,
    );
    assert.equal(await guideOutOfView(), true);
    assert.equal(
      await page.evaluate(
        () => getComputedStyle(document.body).overscrollBehaviorY,
      ),
      'none',
    );

    // Other pages scroll normally again after leaving the conversation.
    await page.evaluate(() => {
      history.pushState(null, '', '/no-such-page');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.getByText('404 Page Not Found').waitFor();
    assert.equal(
      await page.evaluate(
        () => document.getElementById('public-product').inert,
      ),
      false,
    );
    assert.notEqual(
      await page.evaluate(() => getComputedStyle(document.body).overflowY),
      'hidden',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

/** A message said on the top (English) side, already in the conversation. */
function fromTop(id, text) {
  return {
    id,
    conversationId: 123,
    speaker: 'top',
    originalText: text,
    translatedText: `KO(${text})`,
    sourceLang: 'EN-US',
    targetLang: 'KO',
    createdAt: '2026-12-05T09:30:00Z',
  };
}

test("each half shows the partner's recent messages, newest last (issue #13)", async () => {
  const { browser, page, errors } = await openApp({
    messages: [
      fromTop(1, 'one'),
      fromTop(2, 'two'),
      fromTop(3, 'three'),
      fromTop(4, 'four'),
    ],
  });
  try {
    const latest = page.getByTestId('text-output-bottom');
    await latest.waitFor();
    assert.equal(await latest.textContent(), 'KO(four)');
    assert.deepEqual(
      await page.getByTestId('text-earlier-bottom').allTextContents(),
      ['KO(two)', 'KO(three)'],
    );
    // The latest message is scrolled into view.
    assert.ok(await latest.isVisible());
    // One machine translation notice per half, in the reader's language.
    const notice = page.getByTestId('machine-translation-notice-bottom');
    assert.ok(await notice.isVisible());
    assert.equal(
      await notice.textContent(),
      'Microsoft Translator가 자동으로 번역했어요',
    );
    assert.equal(await notice.getAttribute('lang'), 'ko');

    // Two messages sent in a row from the bottom both reach the top half.
    for (const text of ['첫 번째', '두 번째']) {
      await typeDraft(page, 'bottom', text);
      await page.getByTestId('button-check-bottom').click();
      await page.getByTestId('button-approve-bottom').click();
      await waitForDraft(page, 'bottom', '');
    }
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="text-output-top"]')
          ?.textContent === 'EN(두 번째)',
    );
    assert.deepEqual(
      await page.getByTestId('text-earlier-top').allTextContents(),
      ['EN(첫 번째)'],
    );
    const topNotice = page.getByTestId('machine-translation-notice-top');
    assert.ok(await topNotice.isVisible());
    assert.equal(
      await topNotice.textContent(),
      'Automatically translated by Microsoft Translator',
    );
    assert.match(await topNotice.getAttribute('lang'), /^en\b/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

/** A message said on the bottom (Korean) side, already in the conversation. */
function fromBottom(id, text) {
  return {
    ...fromTop(id, text),
    speaker: 'bottom',
    translatedText: `EN(${text})`,
    sourceLang: 'KO',
    targetLang: 'EN-US',
  };
}

/** The scrolling output area of `side`, and the newest translation in it. */
function outputGeometry(page, side) {
  return page.evaluate((s) => {
    const el = document.querySelector(`[data-testid="text-output-${s}"]`);
    const box = el.closest('.overflow-y-auto');
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    return {
      height: box.clientHeight,
      scrollTop: box.scrollTop,
      // At least half of the newest translation (or of the area, if the
      // translation is taller) is on screen inside the area. Works for the
      // rotated top half too, because it compares screen rectangles.
      latestInView:
        box.clientHeight > 0 &&
        Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) >=
          Math.min(r.height, b.height) / 2,
    };
  }, side);
}

test('the newest translation stays in view when earlier messages overflow (issue #13)', async () => {
  const long = (n) =>
    `earlier message ${n} ` +
    'that is long enough to wrap many lines '.repeat(5);
  const { browser, page, errors } = await openApp({
    // A tablet makes long earlier messages overflow while the newest still
    // fits; phone sizes are covered by the issue #17 tests below.
    viewport: { width: 768, height: 1024 },
    // The top side spoke last, so the bottom half (which received) is large.
    messages: [
      fromBottom(1, long(1)),
      fromBottom(2, long(2)),
      fromBottom(3, 'newest from bottom'),
      fromTop(4, long(4)),
      fromTop(5, long(5)),
      fromTop(6, 'newest from top'),
    ],
  });
  try {
    await page.getByTestId('text-output-bottom').waitFor();
    await page.waitForTimeout(700);
    for (const side of ['top', 'bottom']) {
      const g = await outputGeometry(page, side);
      assert.ok(g.latestInView, `${side} newest in view on load`);
    }
    // The small top half overflows and was scrolled to its newest message.
    assert.ok(
      (await outputGeometry(page, 'top')).scrollTop > 0,
      'top scrolled',
    );

    // The top side starts speaking, so the bottom half shrinks; the newest
    // message that was in view is aligned again.
    const before = await outputGeometry(page, 'bottom');
    await page.getByTestId('button-mic-top').click();
    await page.evaluate(() => window.__speak('Yes'));
    await page.waitForTimeout(500);
    const shrunk = await outputGeometry(page, 'bottom');
    assert.ok(shrunk.height < before.height, 'the bottom half shrank');
    assert.ok(
      shrunk.scrollTop > before.scrollTop,
      'aligned again after resize',
    );
    assert.ok(shrunk.latestInView, 'bottom newest in view after shrinking');

    // A reader who scrolled up to an earlier message keeps that position
    // when the area resizes again.
    const area = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="text-output-bottom"]');
      const r = el.closest('.overflow-y-auto').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.move(area.x, area.y);
    await page.mouse.wheel(0, -5000);
    await page.waitForTimeout(300);
    assert.equal((await outputGeometry(page, 'bottom')).scrollTop, 0);
    await page.getByTestId('button-clear-top').click();
    await page.waitForTimeout(500);
    assert.equal((await outputGeometry(page, 'bottom')).scrollTop, 0);

    // Two messages in a row: the first is never shown twice on the top half.
    for (const text of ['첫째', '둘째']) {
      await typeDraft(page, 'bottom', text);
      await page.getByTestId('button-check-bottom').click();
      await page.getByTestId('button-approve-bottom').click();
      await waitForDraft(page, 'bottom', '');
    }
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="text-output-top"]')
          ?.textContent === 'EN(둘째)',
    );
    assert.equal(
      await page
        .getByTestId('half-top')
        .getByText('EN(첫째)', { exact: true })
        .count(),
      1,
    );
    await page.waitForTimeout(700);
    assert.ok(
      (await outputGeometry(page, 'top')).latestInView,
      'top newest in view after new messages',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

/** Two lines of the newest translation at phone width (about 38 px each). */
const TWO_LINES = 76;

/** How far `testId` sticks out of its half, in px (0 when fully inside). */
function overflowOutOfHalf(page, side, testId) {
  return page.evaluate(
    ([s, id]) => {
      const half = document
        .querySelector(`[data-testid="half-${s}"]`)
        .getBoundingClientRect();
      const r = document
        .querySelector(`[data-testid="${id}"]`)
        .getBoundingClientRect();
      return Math.max(
        0,
        half.top - r.top,
        r.bottom - half.bottom,
        half.left - r.left,
        r.right - half.right,
      );
    },
    [side, testId],
  );
}

/**
 * On-screen height of `testId` that is not clipped by its scrolling
 * ancestors or its half.
 */
function visibleHeight(page, testId) {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    let { top, bottom } = el.getBoundingClientRect();
    for (let a = el.parentElement; a; a = a.parentElement) {
      const style = getComputedStyle(a);
      if (
        style.overflowY === 'visible' &&
        !a.dataset.testid?.startsWith('half-')
      )
        continue;
      const r = a.getBoundingClientRect();
      top = Math.max(top, r.top);
      bottom = Math.min(bottom, r.bottom);
    }
    return Math.max(0, bottom - top);
  }, testId);
}

/** Height of the output area of `side`, and whether its content fits. */
function outputArea(page, side) {
  return page.evaluate((s) => {
    const box = document
      .querySelector(`[data-testid="half-${s}"]`)
      .querySelector('.overflow-y-auto');
    return {
      height: box.clientHeight,
      fits: box.scrollHeight <= box.clientHeight + 1,
    };
  }, side);
}

for (const viewport of [
  { width: 375, height: 667 },
  { width: 390, height: 664 },
]) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`at ${size} both halves have room for the partner's translation (issue #17)`, async () => {
    const { browser, page, errors } = await openApp({ viewport });
    try {
      await page.waitForTimeout(300);
      for (const side of ['top', 'bottom']) {
        const area = await outputArea(page, side);
        assert.ok(
          area.height >= TWO_LINES,
          `${side} output area is ${area.height} px`,
        );
        assert.ok(area.fits, `${side} waiting text is not clipped`);
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });

  test(`at ${size} the newest translation is in view on both halves (issue #17)`, async () => {
    const { browser, page, errors } = await openApp({
      viewport,
      messages: [
        fromTop(1, 'Where is the station?'),
        fromBottom(2, '두 블록 직진하세요'),
      ],
    });
    try {
      await page.getByTestId('text-output-top').waitFor();
      await page.waitForTimeout(700);
      for (const side of ['top', 'bottom']) {
        assert.ok(
          (await outputGeometry(page, side)).latestInView,
          `${side} newest in view`,
        );
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });

  test(`at ${size} the approve button stays inside its half with the check panel open (issue #17)`, async () => {
    const { browser, page, errors } = await openApp({ viewport });
    try {
      // Long enough that the draft and the back-translation wrap.
      for (const [side, text] of [
        [
          'bottom',
          '지하철역까지 걸어서 얼마나 걸리는지, 그리고 가는 길에 편의점이 있는지 알려 주세요',
        ],
        [
          'top',
          'How long does it take to walk to the subway station, and is there a convenience store on the way?',
        ],
      ]) {
        if (side === 'bottom') {
          await typeDraft(page, side, text);
          await page.getByTestId(`button-check-${side}`).click();
        } else {
          await speakDraft(page, side, text);
        }
        await page.getByTestId(`button-approve-${side}`).waitFor();
        await page.waitForTimeout(300);
        assert.equal(
          await overflowOutOfHalf(page, side, `button-approve-${side}`),
          0,
          `${side} approve button is inside its half`,
        );
        assert.ok(
          (await visibleHeight(page, `text-back-translation-${side}`)) >= 24,
          `${side} back-translation shows at least one line`,
        );
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}

test('a long dictation is shown in full while listening (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 390, height: 664 },
  });
  try {
    await page.getByTestId('button-mic-bottom').click();
    const text =
      '지하철역까지 걸어서 얼마나 걸리는지 그리고 가는 길에 편의점이 있는지 알려 주세요';
    await page.evaluate((t) => window.__speak(t), text);
    const shown = page.getByTestId('text-dictation-bottom');
    await shown.waitFor();
    assert.equal(await shown.textContent(), text);
    assert.ok(
      (await visibleHeight(page, 'text-dictation-bottom')) >= 60,
      'at least two lines of the dictation are visible',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

/** Number of rendered lines of the text inside the element `testId`. */
function lineCount(page, testId) {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = new Set();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects())
        if (r.width > 0) tops.add(Math.round(r.top));
    }
    return tops.size;
  }, testId);
}

test('at iPhone SE width nothing on the conversation screen is cut off or wrapped (issue #17)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 375, height: 667 },
  });
  try {
    await page.waitForTimeout(300);
    for (const id of ['button-mic-top', 'button-mic-bottom']) {
      const side = id.endsWith('top') ? 'top' : 'bottom';
      assert.equal(await overflowOutOfHalf(page, side, id), 0, id);
    }
    assert.equal(
      await overflowOutOfHalf(page, 'bottom', 'button-keyboard-bottom'),
      0,
      'button-keyboard-bottom',
    );
    // The menu opens from the handle and fits the screen on one line each.
    await page.getByTestId('button-menu').click();
    const width = await page.evaluate(
      () => document.documentElement.clientWidth,
    );
    for (const id of [
      'button-new-conversation',
      'button-open-transcript',
      'link-history',
      'link-account',
    ]) {
      const box = await page.getByTestId(id).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${id} fits`);
      assert.equal(await lineCount(page, id), 1, `${id} label on one line`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

for (const topLang of ['EN-US', 'DE', 'FR', 'ES', 'JA', 'ZH-HANS', 'IT']) {
  for (const width of [375, 399, 400, 430, 639]) {
    test(`at ${width} px the ${topLang} buttons stay inside the top half (issue #17)`, async () => {
      const { browser, page, errors } = await openApp({
        viewport: { width, height: 667 },
        topLang,
      });
      try {
        assert.equal(
          await overflowOutOfHalf(page, 'top', 'button-mic-top'),
          0,
          'button-mic-top',
        );
        await speakDraft(page, 'top', 'Hello there');
        await page.getByTestId('button-approve-top').waitFor();
        assert.equal(
          await overflowOutOfHalf(page, 'top', 'button-approve-top'),
          0,
          'button-approve-top',
        );
        assert.deepEqual(errors, []);
      } finally {
        await browser.close();
      }
    });
  }
}

/** Share of the two halves' total height that `side` takes, from 0 to 1. */
function heightShare(page, side) {
  return page.evaluate((s) => {
    const h = (x) =>
      document
        .querySelector(`[data-testid="half-${x}"]`)
        .getBoundingClientRect().height;
    return h(s) / (h('top') + h('bottom'));
  }, side);
}

test('the composing half grows, and after sending the receiving half does (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 390, height: 664 },
  });
  try {
    await page.waitForTimeout(400);
    assert.ok(Math.abs((await heightShare(page, 'bottom')) - 0.5) < 0.05);
    await page.getByTestId('button-mic-bottom').click();
    await page.waitForTimeout(450);
    assert.ok((await heightShare(page, 'bottom')) > 0.65, 'bottom grew');
    await page.evaluate(() => window.__speak('안녕하세요'));
    await page.getByTestId('button-mic-bottom').click();
    await page.getByTestId('button-approve-bottom').click();
    await page.getByTestId('text-output-top').waitFor();
    await page.waitForTimeout(450);
    assert.ok((await heightShare(page, 'top')) > 0.65, 'the receiver grew');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('only the bottom side has a keyboard, unless the top side cannot speak (issue #20)', async () => {
  const { browser, page, errors } = await openApp();
  try {
    assert.equal(await page.getByTestId('button-keyboard-top').count(), 0);
    assert.equal(await page.getByTestId('input-draft-top').count(), 0);
    await page.getByTestId('button-keyboard-bottom').click();
    const field = page.getByTestId('input-draft-bottom');
    assert.ok(await field.isVisible());
    assert.ok(await field.evaluate((el) => el === document.activeElement));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  const blocked = await openApp({ micError: 'not-allowed' });
  try {
    await blocked.page.getByTestId('button-mic-top').click();
    await blocked.page.getByTestId('text-mic-blocked-top').waitFor();
    await blocked.page.getByTestId('button-keyboard-top').waitFor();
    assert.deepEqual(blocked.errors, []);
  } finally {
    await blocked.browser.close();
  }
});

test('the handle opens the menu by tap or drag and Escape closes it (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 390, height: 664 },
  });
  try {
    const handle = page.getByTestId('button-menu');
    await handle.click();
    await page.getByTestId('link-history').waitFor();
    assert.ok(
      await page
        .getByTestId('button-new-conversation')
        .evaluate((el) => el === document.activeElement),
      'focus moves into the menu',
    );
    await page.keyboard.press('Escape');
    await handle.waitFor();
    assert.equal(await page.getByTestId('link-history').count(), 0);
    assert.ok(await handle.evaluate((el) => el === document.activeElement));

    // Dragging the handle out to the left opens it too.
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId('link-history').waitFor();
    // A tap outside closes it.
    await page.mouse.click(40, 600);
    await page.getByTestId('button-menu').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('the play button reads the newest received translation aloud (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    messages: [fromTop(1, 'Hello'), fromTop(2, 'Where is the station?')],
  });
  try {
    await page.evaluate(() => {
      window.__spoken = [];
      window.speechSynthesis.speak = (u) =>
        window.__spoken.push({ text: u.text, lang: u.lang });
      window.speechSynthesis.cancel = () => {};
      window.speechSynthesis.getVoices = () => [{ lang: 'ko-KR' }];
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text;
        }
      };
    });
    await page.getByTestId('button-play-bottom').click();
    assert.deepEqual(await page.evaluate(() => window.__spoken), [
      { text: 'KO(Where is the station?)', lang: 'ko-KR' },
    ]);
    // The voice follows the message's language after the side switches.
    await page.getByTestId('select-lang-bottom').selectOption('DE');
    await page.getByTestId('button-play-bottom').click();
    assert.equal(
      (await page.evaluate(() => window.__spoken)).at(-1).lang,
      'ko-KR',
    );
    // Nothing to play on the side that has not received anything.
    assert.equal(await page.getByTestId('button-play-top').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Escape closes the menu after focus left it, and a blocked top side keeps its keyboard after clearing (issue #20)', async () => {
  const { browser, page, errors } = await openApp({ micError: 'not-allowed' });
  try {
    await page.getByTestId('button-menu').click();
    await page.getByTestId('link-history').waitFor();
    for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
    assert.equal(
      await page.evaluate(
        () => !!document.activeElement?.closest('#conversation-menu'),
      ),
      false,
      'focus left the menu',
    );
    await page.keyboard.press('Escape');
    await page.getByTestId('button-menu').waitFor();

    await page.getByTestId('button-mic-top').click();
    await page.getByTestId('button-keyboard-top').click();
    await page.getByTestId('input-draft-top').fill('Hello');
    await page.getByTestId('button-clear-top').click();
    await page.getByTestId('button-keyboard-top').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('on a short landscape screen both halves keep the same size (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 844, height: 390 },
  });
  try {
    await page.getByTestId('button-mic-bottom').click();
    await page.waitForTimeout(450);
    assert.ok(Math.abs((await heightShare(page, 'bottom')) - 0.5) < 0.05);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Escape on the transcript sheet closes only the sheet, not the menu (issue #20)', async () => {
  const { browser, page, errors } = await openApp();
  try {
    await page.getByTestId('button-menu').click();
    await page.getByTestId('button-open-transcript').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    assert.equal(await page.getByTestId('button-open-transcript').count(), 1);
    // A second Escape closes the menu.
    await page.keyboard.press('Escape');
    await page.getByTestId('button-menu').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('typing with the on-screen keyboard open leaves the text field whole (issue #20)', async () => {
  // iOS Safari shrinks the viewport to about this height while the keyboard
  // is up; the top side has just received a message, so it was the larger.
  const { browser, page, errors } = await openApp({
    viewport: { width: 402, height: 420 },
    messages: [fromBottom(1, '다리를 다쳤어요. 병원이 어디예요?')],
  });
  try {
    await page.getByTestId('button-keyboard-bottom').click();
    await page.waitForTimeout(450);
    const field = page.getByTestId('input-draft-bottom');
    const box = await field.boundingBox();
    assert.ok(
      (await visibleHeight(page, 'input-draft-bottom')) >= box.height - 1,
      'the whole text field is visible',
    );
    for (const id of ['button-mic-bottom', 'button-clear-bottom']) {
      assert.equal(await overflowOutOfHalf(page, 'bottom', id), 0, id);
    }
    // The waiting top side shows only the message it received.
    assert.equal(await page.getByTestId('button-mic-top').isVisible(), false);
    assert.equal(await page.getByTestId('select-lang-top').isVisible(), false);
    assert.ok((await visibleHeight(page, 'text-output-top')) >= 24);
    await field.fill('어디가 아프세요?');
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').waitFor();
    assert.equal(
      await overflowOutOfHalf(page, 'bottom', 'button-approve-bottom'),
      0,
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('sliding the open menu to the right closes it (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 390, height: 664 },
  });
  try {
    await page.getByTestId('button-menu').click();
    const menu = page.locator('#conversation-menu');
    const box = await menu.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId('button-menu').waitFor();
    assert.equal(await menu.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('typing folds the waiting side on a tall screen too (issue #20)', async () => {
  const { browser, page, errors } = await openApp({
    viewport: { width: 402, height: 874 },
    messages: [fromBottom(1, '다리를 다쳤어요.')],
  });
  try {
    await page.getByTestId('button-keyboard-bottom').click();
    await page.waitForTimeout(450);
    assert.equal(await page.getByTestId('button-mic-top').isVisible(), false);
    assert.ok(
      (await heightShare(page, 'bottom')) > 0.7,
      'the typing side grew',
    );
    // Closing the keyboard by clearing brings the top side back.
    await page.getByTestId('button-clear-bottom').click();
    await page.getByTestId('button-mic-top').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
