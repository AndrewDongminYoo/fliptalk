import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';
import pg from 'pg';

/**
 * End-to-end coverage for returning to the history list from an opened
 * conversation: the list must come back with every page loaded via "더 보기"
 * and at the same scroll position, both with the in-app back link and with the
 * browser back button — also after the opened conversation was reloaded.
 * Leaving through "이 대화 이어가기" forgets the saved position. The same is
 * checked for a searched list (/history?q=...): the term, every loaded page of
 * results and the scroll position must survive the round trip.
 *
 * Throwaway accounts (issuer `e2e-history-scroll`) with session cookies are
 * seeded directly in Postgres, so no Google sign-in is needed. Everything it
 * owns is deleted afterwards (sessions, conversations and messages cascade).
 *
 * Needs the web and API servers running on localhost and DATABASE_URL pointing
 * at the same database the API server uses.
 */

const baseURL = process.env.TEST_BASE_URL || 'http://127.0.0.1:80';

const ISSUER = 'e2e-history-scroll';
const PAGE_SIZE = 100;
const TOTAL = 130;
const run = randomBytes(4).toString('hex');

// Matches only the searched account's seeded titles; the `qx` prefix keeps it
// from ever matching the numeric ids in the seeded messages.
const SEARCH_WORD = `qx${run}`;
const SEARCH_TOTAL = 130;
const OTHER_TOTAL = 30;

const sha256 = (value) =>
  createHash('sha256').update(value).digest('base64url');

let db;
let browser;
let userId;
/** Conversation id by its position in the list (1 = newest). */
let byN;
const token = randomBytes(32).toString('base64url');
let searchUserId;
/** Matching conversation id by its position in the search results (1 = newest). */
let matchByN;
const searchToken = randomBytes(32).toString('base64url');

/** Seeds an account with a session for `sessionToken`; returns its id. */
async function seedUser(label, sessionToken) {
  const user = await db.query(
    `INSERT INTO users (issuer, subject, email, name)
     VALUES ($1, $2, $3, 'History Scroll E2E') RETURNING id`,
    [ISSUER, `e2e-${label}-${run}`, `e2e-${label}-${run}@example.invalid`],
  );
  const id = user.rows[0].id;
  await db.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent)
     VALUES ($1, $2, now() + interval '1 hour', 'e2e history scroll')`,
    [sha256(sessionToken), id],
  );
  return id;
}

/** Gives each conversation one message that does not contain SEARCH_WORD. */
async function seedMessages(ids) {
  await db.query(
    `INSERT INTO messages (conversation_id, speaker, original_text, translated_text, source_lang, target_lang)
     SELECT id, 'bottom', '안녕하세요 ' || id, 'Hello ' || id, 'KO', 'EN-US'
     FROM unnest($1::int[]) AS m(id)`,
    [ids],
  );
}

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required');
  db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  // Remove leftovers from earlier runs that crashed before cleaning up.
  await db.query(
    `DELETE FROM users WHERE issuer = $1 AND created_at < now() - interval '1 hour'`,
    [ISSUER],
  );
  userId = await seedUser('list', token);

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
  await seedMessages([...byN.values()]);

  // Searched account: SEARCH_TOTAL matching conversations interleaved with
  // OTHER_TOTAL non-matching ones, so the filter visibly changes the list.
  searchUserId = await seedUser('search', searchToken);
  const matches = await db.query(
    `INSERT INTO conversations (user_id, title, top_lang, bottom_lang, created_at, updated_at)
     SELECT $1, '검색 스크롤 ' || $3 || ' ' || n, 'EN-US', 'KO',
            now() - (2 * n) * interval '1 minute', now() - (2 * n) * interval '1 minute'
     FROM generate_series(1, $2::int) AS n
     RETURNING id, title`,
    [searchUserId, SEARCH_TOTAL, SEARCH_WORD],
  );
  matchByN = new Map(
    matches.rows.map((r) => [Number(r.title.split(' ').at(-1)), r.id]),
  );
  const others = await db.query(
    `INSERT INTO conversations (user_id, title, top_lang, bottom_lang, created_at, updated_at)
     SELECT $1, '다른 대화 ' || n, 'EN-US', 'KO',
            now() - (2 * n + 1) * interval '1 minute', now() - (2 * n + 1) * interval '1 minute'
     FROM generate_series(1, $2::int) AS n
     RETURNING id`,
    [searchUserId, OTHER_TOTAL],
  );
  await seedMessages([...matchByN.values(), ...others.rows.map((r) => r.id)]);

  browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
});

after(async () => {
  await browser?.close();
  if (db) {
    const ids = [userId, searchUserId].filter(Boolean);
    if (ids.length)
      await db.query('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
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
async function openFromList(page, n, ids = byN, query = '') {
  const id = ids.get(n);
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
  await page.waitForURL(`${baseURL}/history/${id}${query}`);
  await page.getByTestId('link-back-history').waitFor();
  return y;
}

/** Waits for the restored list and checks its card count and position. */
async function expectRestored(page, expectedY, total = TOTAL, query = '') {
  await page.waitForURL(`${baseURL}/history${query}`);
  await waitForCardCount(page, total);
  // Restoration happens right after the cached pages render.
  await page
    .waitForFunction((y) => Math.abs(window.scrollY - y) <= 2, expectedY, {
      timeout: 5_000,
    })
    .catch(() => {});
  // Still there a moment later (nothing scrolls it away afterwards).
  await page.waitForTimeout(500);
  const y = await page.evaluate(() => window.scrollY);
  assert.ok(
    Math.abs(y - expectedY) <= 2,
    `scroll position restored (expected ${expectedY}, got ${y})`,
  );
  assert.equal(await cardCount(page), total, 'all loaded pages still shown');
  assert.equal(
    await page.getByTestId('button-load-more').count(),
    0,
    'no 더 보기 needed again',
  );
}

/** A phone-sized browser context signed in with `sessionToken`. */
async function signedInContext(sessionToken) {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
  });
  await context.addCookies([
    {
      name: '__Host-ft_auth',
      value: sessionToken,
      // Chrome refuses a secure cookie for an http URL, but sends it to localhost.
      url: baseURL.replace(/^http:/, 'https:'),
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  return context;
}

test('going back to the history list keeps loaded pages and scroll position', async () => {
  const context = await signedInContext(token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${baseURL}/history`);
    // Signed in as the seeded account, not as a guest.
    await page
      .getByTestId('text-history-owner')
      .getByText(`e2e-list-${run}@example.invalid`)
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

    // Reloading the opened conversation keeps the place: going back loads
    // the second page again and returns to the same spot.
    y = await openFromList(page, 120);
    await page.reload();
    await page.getByTestId('link-back-history').waitFor();
    await page.goBack();
    await expectRestored(page, y);

    // Leaving through "이 대화 이어가기" clears the saved place.
    await openFromList(page, 110);
    await page.reload();
    await page.getByTestId('button-continue').click();
    await page.waitForURL(`${baseURL}/`);
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem('history-list-place')),
      null,
      'saved place cleared after continuing the conversation',
    );
    await page.goto(`${baseURL}/history`);
    await waitForCardCount(page, PAGE_SIZE);
    await page.waitForTimeout(500);
    assert.equal(
      await page.evaluate(() => window.scrollY),
      0,
      'list starts at the top after continuing a conversation',
    );

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('going back to a searched history list keeps the term, loaded pages and scroll position', async () => {
  const context = await signedInContext(searchToken);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const query = `?${new URLSearchParams({ q: SEARCH_WORD })}`;
  const search = page.getByTestId('input-search');

  /** The box, the URL, the cards and the highlights all show the term. */
  async function expectSearchShown() {
    assert.equal(await search.inputValue(), SEARCH_WORD, 'search box kept');
    assert.equal(new URL(page.url()).searchParams.get('q'), SEARCH_WORD);
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="card-conversation-"]')].map(
        (el) => el.textContent ?? '',
      ),
    );
    assert.ok(
      shown.every((t) => t.includes(SEARCH_WORD)),
      'only matching conversations listed',
    );
  }

  try {
    await page.goto(`${baseURL}/history`);
    await page
      .getByTestId('text-history-owner')
      .getByText(`e2e-search-${run}@example.invalid`)
      .waitFor();
    // Unfiltered first page mixes matching and non-matching conversations.
    await waitForCardCount(page, PAGE_SIZE);

    await search.fill(SEARCH_WORD);
    await page.waitForURL(`${baseURL}/history${query}`);
    await page.getByTestId(`card-conversation-${matchByN.get(1)}`).waitFor();
    await waitForCardCount(page, PAGE_SIZE);
    await expectSearchShown();
    await page.getByTestId('button-load-more').click();
    await waitForCardCount(page, SEARCH_TOTAL);
    await page.getByTestId('button-load-more').waitFor({ state: 'detached' });
    await expectSearchShown();

    // In-app back link on the opened conversation.
    let y = await openFromList(page, 115, matchByN, query);
    await page.getByTestId('link-back-history').click();
    await expectRestored(page, y, SEARCH_TOTAL, query);
    await expectSearchShown();

    // Browser back button, from a different spot on the second page.
    y = await openFromList(page, 125, matchByN, query);
    await page.goBack();
    await expectRestored(page, y, SEARCH_TOTAL, query);
    await expectSearchShown();

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
