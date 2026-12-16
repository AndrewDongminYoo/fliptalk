import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';

test('transcript traps keyboard focus, blocks background interaction, and restores its opener', async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 402, height: 874 },
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() =>
      localStorage.setItem('maju.activeConversationId', '123'),
    );
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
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
        '/api/translation/languages': [
          {
            code: 'EN-US',
            nativeName: 'English (US)',
            name: 'English',
            speechLocale: 'en-US',
          },
          {
            code: 'KO',
            nativeName: '한국어',
            name: 'Korean',
            speechLocale: 'ko-KR',
          },
        ],
        '/api/conversations/123': {
          id: 123,
          topLang: 'EN-US',
          bottomLang: 'KO',
          messages: [
            {
              id: 1,
              speaker: 'bottom',
              sourceLang: 'FR',
              targetLang: 'DE',
              originalText: 'Bonjour',
              translatedText: 'Guten Tag',
              createdAt: '2026-12-04T10:00:00Z',
            },
          ],
        },
      };
      assert.ok(path in responses, `unexpected API call: ${path}`);
      await route.fulfill({ json: responses[path] });
    });
    const baseURL = process.env.TEST_BASE_URL || 'http://127.0.0.1:80';
    await page.goto(baseURL);
    // The transcript opens from the menu behind the divider's handle.
    await page.getByTestId('button-menu').click();
    const opener = page.getByRole('button', {
      name: '이번 대화 기록',
      exact: true,
    });
    await opener.waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'ko');
    // Only the bottom (device owner's) side has a text field.
    assert.ok(
      await page
        .getByTestId('input-draft-bottom')
        .evaluate((element) => element.labels.length),
    );
    for (const side of ['top', 'bottom']) {
      assert.ok(
        await page
          .getByTestId(`select-lang-${side}`)
          .evaluate((element) => element.labels.length),
      );
    }
    assert.equal(
      await page.getByTestId('text-output-top').getAttribute('lang'),
      'de',
    );
    // Focus moves just after the dialog enters or leaves the DOM, so wait for
    // it instead of reading it once.
    const focused = async (locator) =>
      page.waitForFunction(
        (element) => element === document.activeElement,
        await locator.elementHandle(),
        { timeout: 5_000 },
      );
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: '이번 대화', exact: true });
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('aria-modal'), 'true');
    const close = dialog.getByRole('button', { name: '대화 기록 닫기' });
    await focused(close);
    for (const key of ['Tab', 'Shift+Tab', 'Tab']) {
      await page.keyboard.press(key);
      assert.ok(
        await dialog.evaluate((element) =>
          element.contains(document.activeElement),
        ),
      );
    }
    assert.ok(
      await page
        .getByTestId('half-bottom')
        .evaluate((element) => !!element.closest('[aria-hidden="true"]')),
    );
    // A visible control behind the dialog cannot take focus.
    await page
      .getByTestId('button-keyboard-bottom')
      .evaluate((element) => element.focus());
    assert.ok(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    );
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await focused(opener);
    await opener.click();
    await close.click();
    await dialog.waitFor({ state: 'hidden' });
    await focused(opener);
    await opener.click();
    await focused(close);
    // The dialog starts to listen for outside clicks in a zero-delay timer that
    // can run after focus moves. A later timer runs after that one.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.mouse.click(4, 4);
    await dialog.waitFor({ state: 'hidden' });
    await focused(opener);
    await page.keyboard.press('Escape');
    await page.getByTestId('button-keyboard-bottom').click();
    const input = page.getByTestId('input-draft-bottom');
    await input.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.ok(
      await input.evaluate(
        (element) =>
          element === document.activeElement &&
          parseFloat(getComputedStyle(element).outlineWidth) >= 2,
      ),
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
