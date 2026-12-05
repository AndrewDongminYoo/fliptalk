import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

/**
 * Guards the one-request conversation bootstrap against the real API.
 * Requires both the web and API server workflows to be running.
 *
 * Run with:
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium) \
 *   pnpm --filter @workspace/face-translate run test:first-screen
 *
 * TEST_BASE_URL overrides the usual preview URL. No saved cookies, local
 * storage, seeded identity, or mocked API responses are used.
 */
const baseURL =
  process.env.TEST_BASE_URL ||
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : 'http://127.0.0.1:80');

test(
  'a fresh visitor opens a conversation in one session request and reuses it on reload',
  {
    timeout: 60_000,
  },
  async (t) => {
    const browser = await chromium.launch({
      executablePath:
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
      args: ['--no-sandbox'],
    });
    // An isolated context is a fresh profile, even when other tests have run.
    const context = await browser.newContext({
      viewport: { width: 402, height: 874 },
    });
    let conversationId;
    t.after(async () => {
      try {
        if (conversationId) {
          // Delete only the conversation created by this isolated guest.
          const deleted = await context.request.delete(
            new URL(`/api/conversations/${conversationId}`, baseURL).href,
          );
          assert.ok(
            deleted.ok(),
            `test conversation cleanup failed: ${deleted.status()}`,
          );
        }
      } finally {
        await browser.close();
      }
    });
    const page = await context.newPage();
    const requests = [];
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        url.pathname === '/api/auth/session' ||
        url.pathname === '/api/conversations'
      ) {
        requests.push({
          method: request.method(),
          path: url.pathname + url.search,
        });
      }
    });

    async function expectConversationScreen() {
      // The composer is only mounted once real conversation data is present.
      await expect(page.getByTestId('select-lang-top')).toBeVisible();
      await expect(page.getByTestId('button-keyboard-bottom')).toBeVisible();
      await expect(page.getByTestId('button-keyboard-bottom')).toBeEnabled();
      // Include mount effects and trailing requests, not just the first paint.
      await page.waitForLoadState('networkidle');
    }

    const firstSession = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/session' &&
        response.request().method() === 'POST',
    );
    await page.goto(new URL('/', baseURL).href);
    const response = await firstSession;
    assert.equal(response.status(), 200, 'session bootstrap must succeed');
    const session = await response.json();
    const id = session.conversation?.id;
    assert.ok(
      Number.isInteger(id) && id > 0,
      'session must include a conversation',
    );
    conversationId = id;
    assert.equal(session.user, null, 'a fresh profile must be a guest');

    await expectConversationScreen();
    assert.deepEqual(
      requests,
      [{ method: 'POST', path: '/api/auth/session' }],
      'first screen must use one session request and no separate conversation creation',
    );
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
      String(id),
      'remember the conversation supplied by the session',
    );

    requests.length = 0;
    const reloadedSession = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/auth/session' &&
        res.request().method() === 'GET',
    );
    await page.reload();
    const reloaded = await reloadedSession;
    assert.equal(reloaded.status(), 200);
    assert.equal(
      (await reloaded.json()).conversation?.id,
      id,
      'reload must return the original conversation',
    );
    await expectConversationScreen();
    assert.deepEqual(
      requests,
      [{ method: 'GET', path: `/api/auth/session?conversationId=${id}` }],
      'reload must look up the remembered conversation without creating another',
    );
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
      String(id),
      'reload must keep the same active conversation',
    );
    assert.deepEqual(errors, [], 'no uncaught browser errors');
  },
);
