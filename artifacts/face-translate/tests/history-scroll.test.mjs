import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';
import pg from 'pg';

/**
 * End-to-end coverage for returning to the history list from an opened
 * conversation: the list must come back with every page loaded via "더 보기"
 * and at the same scroll position, both with the in-app back link and with the
 * browser back button.
 *
 * A throwaway account (issuer `e2e-history-scroll`) with a session cookie is
 * seeded directly in Postgres, so no Google sign-in is needed. Everything it
 * owns is deleted afterwards (sessions, conversations and messages cascade).
 *
 * Needs the web and API workflows running and DATABASE_URL pointing at the
 * same database the API server uses.
 */

const baseURL =
  process.env.TEST_BASE_URL ||
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : 'http://127.0.0.1:80');

const ISSUER = 'e2e-history-scroll';
const PAGE_SIZE = 100;
const TOTAL = 130;
const run = randomBytes(4).toString('hex');

const sha256 = (value) =>
  createHash('sha256').update(value).digest('base64url');

let db;
let browser;
let userId;
/** Conversation id by its position in the list (1 = newest). */
let byN;
const token = randomBytes(32).toString('base64url');

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required');
  db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  // Remove leftovers from earlier runs that crashed before cleaning up.
  await db.query(
    `DELETE FROM users WHERE issuer = $1 AND created_at < now() - interval '1 hour'`,
    [ISSUER],
  );
  const user = await db.query(
    `INSERT INTO users (issuer, subject, email, name)
     VALUES ($1, $2, $3, 'History Scroll E2E') RETURNING id`,
    [ISSUER, `e2e-${run}`, `e2e-${run}@example.invalid`],
  );
  userId = user.rows[0].id;
  await db.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent)
     VALUES ($1, $2, now() + interval '1 hour', 'e2e history scroll')`,
    [sha256(token), userId],
  );

  // n = 1 is the newest; distinct minutes keep the list order deterministic.
  const conversations = await db.query(
    `INSERT INTO conversations (user_id, title, top_lang, bottom_lang, created_at, updated_at)
     SELECT $1, '스크롤 테스트 ' || n, 'EN-US', 'KO',
            now() - n * interval '1 minute', now() - n * interval '1 minute'
     FROM generate_series(1, $2::int) AS n
     RETURNING id, title`,
    [userId, TOTAL],
  );
  byN = new Map(
    conversations.rows.map((r) => [Number(r.title.split(' ').at(-1)), r.id]),
  );
  await db.query(
    `INSERT INTO messages (conversation_id, speaker, original_text, translated_text, source_lang, target_lang)
     SELECT id, 'bottom', '안녕하세요 ' || id, 'Hello ' || id, 'KO', 'EN-US'
     FROM unnest($1::int[]) AS m(id)`,
    [[...byN.values()]],
  );

  browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
});

after(async () => {
  await browser?.close();
  if (db) {
    if (userId) await db.query('DELETE FROM users WHERE id = $1', [userId]);
    await db.end();
  }
});

const cardCount = (page) =>
  page.evaluate(
    () =>
      document.querySelectorAll('[data-testid^="card-conversation-"]').length,
  );

/** Waits until exactly `n` conversation cards are rendered. */
async function waitForCardCount(page, n) {
  await page.waitForFunction(
    (expected) =>
      document.querySelectorAll('[data-testid^="card-conversation-"]')
        .length === expected,
    n,
    { timeout: 15_000 },
  );
}

/**
 * Scrolls so the card at list position `n` sits mid-screen, opens it, and
 * returns the scroll position the list had when it was opened.
 */
async function openFromList(page, n) {
  const id = byN.get(n);
  await page
    .getByTestId(`card-conversation-${id}`)
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // Let the scroll settle (and any card entrance animation finish).
  await page.waitForTimeout(800);
  const y = await page.evaluate(() => window.scrollY);
  assert.ok(y > 1000, `list scrolled well down before opening (y=${y})`);
  // Click by coordinates: Playwright's locator click may scroll the page
  // first, which would change the position the list saves.
  const box = await page.getByTestId(`link-conversation-${id}`).boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= 874, 'link on screen');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForURL(`${baseURL}/history/${id}`);
  await page.getByTestId('link-back-history').waitFor();
  return y;
}

/** Waits for the restored list and checks its card count and position. */
async function expectRestored(page, expectedY) {
  await page.waitForURL(`${baseURL}/history`);
  await waitForCardCount(page, TOTAL);
  // Restoration happens right after the cached pages render.
  await page.waitForFunction(
    (y) => Math.abs(window.scrollY - y) <= 2,
    expectedY,
    { timeout: 5_000 },
  ).catch(() => {});
  // Still there a moment later (nothing scrolls it away afterwards).
  await page.waitForTimeout(500);
  const y = await page.evaluate(() => window.scrollY);
  assert.ok(
    Math.abs(y - expectedY) <= 2,
    `scroll position restored (expected ${expectedY}, got ${y})`,
  );
  assert.equal(await cardCount(page), TOTAL, 'all loaded pages still shown');
  assert.equal(
    await page.getByTestId('button-load-more').count(),
    0,
    'no 더 보기 needed again',
  );
}

test('going back to the history list keeps loaded pages and scroll position', async () => {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
  });
  await context.addCookies([
    {
      name: '__Host-ft_auth',
      value: token,
      url: baseURL,
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${baseURL}/history`);
    // Signed in as the seeded account, not as a guest.
    await page
      .getByTestId('text-history-owner')
      .getByText(`e2e-${run}@example.invalid`)
      .waitFor();
    await waitForCardCount(page, PAGE_SIZE);
    await page.getByTestId('button-load-more').click();
    await waitForCardCount(page, TOTAL);
    await page.getByTestId('button-load-more').waitFor({ state: 'detached' });

    // In-app back link on the opened conversation.
    let y = await openFromList(page, 115);
    await page.getByTestId('link-back-history').click();
    await expectRestored(page, y);

    // Browser back button, from a different spot on the second page.
    y = await openFromList(page, 125);
    await page.goBack();
    await expectRestored(page, y);

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
