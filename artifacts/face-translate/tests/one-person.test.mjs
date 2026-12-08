import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const baseURL = process.env.TEST_BASE_URL || 'http://localhost:80';
const languages = [
  {
    code: 'EN-US',
    nativeName: 'English',
    name: 'English',
    speechLocale: 'en-US',
  },
  { code: 'KO', nativeName: '한국어', name: 'Korean', speechLocale: 'ko-KR' },
  { code: 'AR', nativeName: 'العربية', name: 'Arabic', speechLocale: 'ar-SA' },
];

async function openApp({
  voices = true,
  recognition = true,
  blocked = false,
  ownerLanguage = 'KO',
  synthesis = true,
} = {}) {
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const state = { messages: [], checks: [], failures: [] };
  await page.addInitScript(
    ({ voices, recognition, blocked, synthesis }) => {
      localStorage.setItem('maju.activeConversationId', '123');
      window.__events = [];
      window.umami = {
        track: (name, data) => window.__events.push({ name, data }),
      };
      window.__spoken = [];
      window.__cancelled = 0;
      window.__voices = voices ? [{ lang: 'en-US' }, { lang: 'ko-KR' }] : [];
      const synth = new EventTarget();
      synth.getVoices = () => window.__voices;
      synth.cancel = () => {
        window.__cancelled++;
      };
      synth.speak = (u) => {
        window.__spoken.push({ text: u.text, lang: u.lang });
        u.onstart?.();
      };
      Object.defineProperty(window, 'speechSynthesis', {
        value: synthesis ? synth : undefined,
      });
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text;
        }
      };
      class Recognition {
        start() {
          window.__recognizer = this;
          if (blocked)
            setTimeout(() => this.onerror?.({ error: 'not-allowed' }), 0);
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      window.SpeechRecognition = recognition ? Recognition : undefined;
      window.webkitSpeechRecognition = undefined;
      window.__say = (text) =>
        window.__recognizer.onresult({ results: [[{ transcript: text }]] });
    },
    { voices, recognition, blocked, synthesis },
  );
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/translate/check') {
      const data = req.postDataJSON();
      state.checks.push(data);
      return route.fulfill({
        json: {
          translatedText: `translated(${data.text})`,
          backTranslatedText: `checked(${data.text})`,
          detectedSourceLang: data.sourceLang,
        },
      });
    }
    if (path === '/api/conversations/123/messages') {
      const failure = state.failures.shift();
      if (failure)
        return route.fulfill({ status: failure, json: { error: 'save' } });
      const message = {
        ...req.postDataJSON(),
        id: state.messages.length + 1,
        conversationId: 123,
        createdAt: new Date().toISOString(),
      };
      state.messages.push(message);
      return route.fulfill({ status: 201, json: message });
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
        bottomLang: ownerLanguage,
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
        messages: state.messages,
      },
    };
    if (!(path in responses)) return route.fulfill({ json: [] });
    return route.fulfill({ json: responses[path] });
  });
  await page.goto(baseURL);
  await page.getByTestId('half-bottom').waitFor();
  return { browser, page, state, errors };
}

async function switchMode(page) {
  await page.getByTestId('button-menu').click();
  await page.getByTestId('button-switch-mode').click();
}

async function sendOwner(page, text = '안녕하세요') {
  await page.getByTestId('button-keyboard-bottom').click();
  await page.getByTestId('input-draft-bottom').fill(text);
  await page.getByTestId('button-check-bottom').click();
  await expect(page.getByTestId('text-back-translation-bottom')).toHaveText(
    `checked(${text})`,
  );
  await page.getByTestId('button-approve-bottom').click();
  await expect(page.getByTestId('text-sent-bottom')).toHaveText('보냈어요');
}

test('one-person mode keeps messages, checks owner drafts, speaks and saves partner turns without approval', async () => {
  const { browser, page, state, errors } = await openApp();
  try {
    assert.equal(await page.getByTestId('one-person-thread').count(), 0);
    await switchMode(page);
    await page.getByTestId('one-person-thread').waitFor();
    assert.equal(
      await page
        .getByTestId('half-top')
        .evaluate((e) => getComputedStyle(e).rotate),
      'none',
    );
    await sendOwner(page);
    await expect
      .poll(() => page.evaluate(() => window.__spoken.length))
      .toBe(1);
    assert.deepEqual(await page.evaluate(() => window.__spoken[0]), {
      text: 'translated(안녕하세요)',
      lang: 'en-US',
    });
    await page.getByTestId('solo-play-1').click(); // Stop.
    await expect(page.getByTestId('solo-play-1')).toHaveAttribute(
      'aria-label',
      '다시 듣기',
    );
    await page.getByTestId('solo-play-1').click();
    await expect
      .poll(() => page.evaluate(() => window.__spoken.length))
      .toBe(2);
    const cancellations = await page.evaluate(() => window.__cancelled);
    await page
      .getByRole('button', { name: '상대방 차례', exact: true })
      .click();
    assert.ok((await page.evaluate(() => window.__cancelled)) > cancellations);
    assert.equal(await page.evaluate(() => window.__recognizer.lang), 'en-US');
    await page.evaluate(() => {
      window.__say('hello');
      window.__recognizer.onend();
    });
    await expect(page.getByTestId('solo-message-2')).toContainText(
      'translated(hello)',
    );
    await expect(
      page
        .getByTestId('one-person-thread')
        .getByTestId('machine-translation-notice'),
    ).toHaveText('Microsoft Translator가 자동으로 번역했어요');
    if (process.env.TEST_SCREENSHOT_PATH) {
      await page.waitForFunction(
        () =>
          getComputedStyle(
            document.querySelector('[data-testid="solo-message-2"]'),
          ).opacity === '1',
      );
      await page.screenshot({ path: process.env.TEST_SCREENSHOT_PATH });
    }
    assert.equal(state.messages[1].speaker, 'top');
    assert.equal(state.messages[1].targetLang, 'KO');
    assert.equal(
      await page.getByTestId('text-back-translation-top').count(),
      0,
    );
    assert.equal(await page.evaluate(() => window.__spoken.length), 2);
    await page.getByTestId('solo-play-2').click();
    assert.equal(
      await page.evaluate(() => window.__spoken.at(-1).lang),
      'ko-KR',
    );
    await switchMode(page);
    await expect(page.getByTestId('text-output-bottom')).toHaveText(
      'translated(hello)',
    );
    await switchMode(page);
    await page.reload();
    await expect(page.getByTestId('solo-message-1')).toBeVisible();
    assert.equal(
      await page.evaluate(() => window.__spoken.length),
      0,
      'reload must not replay history',
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('opening a microphone cancels playback waiting for a late voice', async () => {
  const { browser, page } = await openApp({ voices: false });
  try {
    await switchMode(page);
    await sendOwner(page);
    await page.getByTestId('button-mic-top').click();
    await page.evaluate(() => {
      window.__voices = [{ lang: 'en-US' }];
      window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    });
    await expect(page.getByTestId('solo-play-1')).toHaveAttribute(
      'aria-label',
      '다시 듣기',
    );
    assert.equal(await page.evaluate(() => window.__spoken.length), 0);
  } finally {
    await browser.close();
  }
});

test('missing synthesis explains the fallback and playback errors are recorded', async () => {
  const { browser, page } = await openApp({ synthesis: false });
  try {
    await switchMode(page);
    await sendOwner(page);
    await expect(page.getByTestId('text-solo-notice')).toContainText(
      '큰 번역문',
    );
    assert.ok(
      await page.evaluate(() =>
        window.__events.some(
          (e) =>
            e.name === 'translation_playback_failed' &&
            e.data.reason === 'unsupported',
        ),
      ),
    );
  } finally {
    await browser.close();
  }
  const app = await openApp();
  try {
    await switchMode(app.page);
    await app.page.evaluate(() => {
      window.speechSynthesis.speak = (u) =>
        u.onerror?.({ error: 'not-allowed' });
    });
    await sendOwner(app.page);
    await expect(app.page.getByTestId('text-solo-notice')).toContainText(
      '큰 번역문',
    );
    assert.ok(
      await app.page.evaluate(() =>
        window.__events.some(
          (e) =>
            e.name === 'translation_playback_failed' &&
            e.data.reason === 'error',
        ),
      ),
    );
  } finally {
    await app.browser.close();
  }
});

test('Arabic owner controls are RTL, localized, upright and at least 44 pixels', async () => {
  const { browser, page } = await openApp({ ownerLanguage: 'AR' });
  try {
    await switchMode(page);
    await expect(page.getByTestId('one-person-thread')).toHaveAttribute(
      'dir',
      'rtl',
    );
    for (const side of ['top', 'bottom']) {
      await expect(page.getByTestId(`half-${side}`)).toHaveAttribute(
        'dir',
        'rtl',
      );
      assert.equal(
        await page
          .getByTestId(`half-${side}`)
          .evaluate((e) => getComputedStyle(e).rotate),
        'none',
      );
    }
    await expect(page.getByTestId('button-mic-top')).toHaveAttribute(
      'aria-label',
      'دور الطرف الآخر',
    );
    for (const button of await page
      .locator('button:visible, select:visible')
      .all()) {
      const rect = await button.boundingBox();
      assert.ok(
        rect.width >= 44 && rect.height >= 44,
        `small control ${await button.getAttribute('data-testid')}`,
      );
    }
    await page.getByTestId('button-keyboard-bottom').click();
    await page.getByTestId('input-draft-bottom').fill('مرحبا');
    await switchMode(page);
    await switchMode(page);
    await expect(page.getByTestId('input-draft-bottom')).toHaveValue('مرحبا');
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  } finally {
    await browser.close();
  }
});

test('owner check and send stay usable when the on-screen keyboard reduces the viewport', async () => {
  const { browser, page } = await openApp();
  try {
    await switchMode(page);
    await page.getByTestId('button-keyboard-bottom').click();
    await page.setViewportSize({ width: 375, height: 420 });
    await page.getByTestId('input-draft-bottom').fill('안녕하세요');
    await page.getByTestId('button-check-bottom').click();
    const back = page.getByTestId('text-back-translation-bottom');
    await expect(back).toHaveText('checked(안녕하세요)');
    await expect(back).toBeInViewport();
    await page.getByTestId('button-approve-bottom').click();
    await expect(page.getByTestId('text-sent-bottom')).toHaveText('보냈어요');
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  } finally {
    await browser.close();
  }
});

for (const blocked of [false, true]) {
  test(`partner typing fallback (${blocked ? 'blocked' : 'unsupported'}) saves without a check step and retries failed saves`, async () => {
    const { browser, page, state } = await openApp({
      recognition: blocked,
      blocked,
    });
    try {
      await switchMode(page);
      if (blocked) {
        await page.getByTestId('button-mic-top').click();
        await page.getByTestId('text-mic-blocked-top').waitFor();
      }
      state.failures.push(500);
      await page.getByTestId('button-keyboard-top').click();
      await page.getByTestId('input-draft-top').fill('reply');
      await page.getByTestId('button-check-top').click();
      await page.getByTestId('alert-error-top').waitFor();
      assert.equal(state.messages.length, 0);
      await page.getByTestId('button-retry-top').click();
      await expect(page.getByTestId('solo-message-1')).toContainText(
        'translated(reply)',
      );
      assert.equal(state.checks.length, 1);
      assert.equal(state.messages[0].speaker, 'top');
    } finally {
      await browser.close();
    }
  });
}

test('missing voices retains large translation, reports failure, and late voices can replay', async () => {
  const { browser, page, errors } = await openApp({ voices: false });
  try {
    await switchMode(page);
    await sendOwner(page);
    await expect(page.getByTestId('text-solo-notice')).toContainText(
      '큰 번역문',
    );
    await expect(page.getByTestId('solo-message-1')).toContainText(
      'translated(안녕하세요)',
    );
    assert.equal(await page.evaluate(() => window.__spoken.length), 0);
    assert.ok(
      await page.evaluate(() =>
        window.__events.some(
          (e) =>
            e.name === 'translation_playback_failed' &&
            e.data.reason === 'no_voice',
        ),
      ),
    );
    await page.getByTestId('solo-play-1').click();
    await page.evaluate(() => {
      window.__voices = [{ lang: 'en-US' }];
      window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    });
    await expect
      .poll(() => page.evaluate(() => window.__spoken.length))
      .toBe(1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
