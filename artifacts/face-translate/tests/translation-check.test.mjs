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
];

/**
 * `failures` lists HTTP statuses returned, in order, before the API answers
 * normally: `check` for /api/translate/check, `save` for saving a message.
 * `micError` makes the fake recognizer fail with that error code on start;
 * `'throw'` makes start() itself throw.
 */
async function openApp({ failures = {}, micError = null } = {}) {
  const pending = {
    check: [...(failures.check ?? [])],
    save: [...(failures.save ?? [])],
  };
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = { checks: [], sent: [] };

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
    if (path === '/api/conversations/123/messages' && method === 'POST') {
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
          conversationId: 123,
          ...body,
          createdAt: '2026-12-05T10:00:00Z',
        },
      });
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
      '/api/conversations/123': {
        id: 123,
        title: null,
        topLang: 'EN-US',
        bottomLang: 'KO',
        createdAt: '2026-12-05T09:00:00Z',
        updatedAt: '2026-12-05T09:00:00Z',
        messages: [],
      },
    };
    assert.ok(path in responses, `unexpected API call: ${method} ${path}`);
    await route.fulfill({ json: responses[path] });
  });

  await page.goto(baseURL);
  await page.getByTestId('input-draft-bottom').waitFor();
  return { browser, page, state, errors };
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
    const input = page.getByTestId('input-draft-bottom');
    await input.fill('차 좀 빼 주세요');
    // No live translation while typing.
    await page.waitForTimeout(800);
    assert.equal(state.checks.length, 0);

    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('text-back-translation-bottom').waitFor();
    assert.equal(
      await page.getByTestId('text-back-translation-bottom').textContent(),
      'KO(차 좀 빼 주세요)',
    );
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

test('typing while listening stops dictation and ignores late speech results', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    const mic = page.getByTestId('button-mic-bottom');
    await mic.click();
    await page.evaluate(() => window.__speak('안녕하세'));
    await waitForDraft(page, 'bottom', '안녕하세');
    const input = page.getByTestId('input-draft-bottom');
    await input.fill('안녕하세요, 반갑습니다');
    assert.equal(await mic.getAttribute('aria-label'), '말하기');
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
    await page.getByTestId('input-draft-top').fill('Hello');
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
    await page.getByTestId('input-draft-top').fill('Hello');
    await page.getByTestId('button-check-top').click();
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
    await page.getByTestId('input-draft-top').fill('Hello');
    await page.getByTestId('button-check-top').click();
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
    await page.getByTestId('input-draft-bottom').fill('안녕하세요');
    await page.getByTestId('button-check-bottom').click();
    await page.getByTestId('button-approve-bottom').click();
    const alert = page.getByTestId('alert-error-bottom');
    await alert.waitFor();
    assert.equal(await alert.getAttribute('data-error'), 'save');
    assert.equal(await alert.getAttribute('lang'), 'ko');
    assert.match(await alert.textContent(), /저장하지 못했어요/);
    await page.getByTestId('button-retry-bottom').click();
    await waitForDraft(page, 'bottom', '');
    assert.equal(state.failedSaves, 1);
    assert.equal(state.sent.length, 1);
    assert.equal(state.checks.length, 1);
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
