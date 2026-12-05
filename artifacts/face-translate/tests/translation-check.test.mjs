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

async function openApp() {
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = { checks: [], sent: [] };

  await page.addInitScript(() => {
    localStorage.setItem('maju.activeConversationId', '123');
    const recs = [];
    class FakeRecognition {
      constructor() {
        recs.push(this);
      }
      start() {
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
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (path === '/api/translate/check' && method === 'POST') {
      const body = req.postDataJSON();
      state.checks.push(body);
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
