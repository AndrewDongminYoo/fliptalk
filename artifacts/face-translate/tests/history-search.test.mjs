import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';
import pg from 'pg';

/**
 * End-to-end coverage for history search against the real API and database.
 * A throwaway account (issuer `e2e-history-search`) with a session cookie is
 * seeded directly in Postgres, so no Google sign-in is needed. Everything it
 * owns is deleted afterwards (sessions, conversations and messages cascade).
 *
 * Needs the web and API servers running on localhost and DATABASE_URL pointing
 * at the same database the API server uses.
 */

const baseURL = process.env.TEST_BASE_URL || 'http://127.0.0.1:80';

const ISSUER = 'e2e-history-search';
const PAGE_SIZE = 100;
const run = randomBytes(4).toString('hex');
/** Appears only in one conversation's message. */
const UNIQUE_WORD = `zq${run}unique`;
/** Shared by more than one page of conversations. */
const PAGED_WORD = `zq${run}paged`;
const PAGED_COUNT = PAGE_SIZE + 5;
/** Conversations that match neither word. */
const OTHER_COUNT = 3;
const TOTAL = 1 + PAGED_COUNT + OTHER_COUNT;

const sha256 = (value) =>
  createHash('sha256').update(value).digest('base64url');

let db;
let browser;
let userId;
let uniqueId;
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
     VALUES ($1, $2, $3, 'History Search E2E') RETURNING id`,
    [ISSUER, `e2e-${run}`, `e2e-${run}@example.invalid`],
  );
  userId = user.rows[0].id;
  await db.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent)
     VALUES ($1, $2, now() + interval '1 hour', 'e2e history search')`,
    [sha256(token), userId],
  );

  // n = 1 is the newest; distinct minutes keep the list order deterministic.
  const conversations = await db.query(
    `INSERT INTO conversations (user_id, title, top_lang, bottom_lang, created_at, updated_at)
     SELECT $1, '검색 테스트 ' || n, 'EN-US', 'KO',
            now() - n * interval '1 minute', now() - n * interval '1 minute'
     FROM generate_series(1, $2::int) AS n
     RETURNING id, title`,
    [userId, TOTAL],
  );
  const byN = new Map(
    conversations.rows.map((r) => [Number(r.title.split(' ').at(-1)), r.id]),
  );
  uniqueId = byN.get(1);
  const text = (n) =>
    n === 1
      ? `오늘 ${UNIQUE_WORD} 이야기를 했어요`
      : n <= 1 + PAGED_COUNT
        ? `회의 메모 ${PAGED_WORD} ${n}`
        : `평범한 인사 ${n}`;
  const ids = [];
  const texts = [];
  for (const [n, id] of byN) {
    ids.push(id);
    texts.push(text(n));
  }
  await db.query(
    `INSERT INTO messages (conversation_id, speaker, original_text, translated_text, source_lang, target_lang)
     SELECT id, 'bottom', t, 'translated: ' || t, 'KO', 'EN-US'
     FROM unnest($1::int[], $2::text[]) AS m(id, t)`,
    [ids, texts],
  );
  // More than one page of newer named empties must not consume page slots,
  // even when their titles match the active search.
  await db.query(
    `INSERT INTO conversations (user_id, title, top_lang, bottom_lang)
     SELECT $1, $2, 'JA', 'FR' FROM generate_series(1, 110)`,
    [userId, PAGED_WORD],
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

const cards = (page) => page.locator('[data-testid^="card-conversation-"]');

test('a new guest sees empty history until the first approved message', async () => {
  const context = await browser.newContext();
  let id;
  try {
    const page = await context.newPage();
    await page.goto(baseURL);
    await page.getByTestId('button-keyboard-bottom').waitFor();
    id = Number(
      await page.evaluate(() =>
        localStorage.getItem('maju.activeConversationId'),
      ),
    );
    assert.ok(id > 0);
    await context.request.patch(`${baseURL}/api/conversations/${id}`, {
      data: { title: 'guest named empty' },
    });
    await page.goto(`${baseURL}/history`);
    await page.getByText('아직 마주 앉은 기록이 없어요').waitFor();
    assert.equal(await cards(page).count(), 0);
    assert.equal(await totalConversations(page), '0');
    const active = await context.request.get(
      `${baseURL}/api/conversations/${id}`,
    );
    assert.equal(active.status(), 200);
    const save = await context.request.post(
      `${baseURL}/api/conversations/${id}/messages`,
      {
        data: {
          speaker: 'bottom',
          originalText: 'guest first message',
          translatedText: '첫 메시지',
          sourceLang: 'KO',
          targetLang: 'EN-US',
        },
      },
    );
    assert.equal(save.status(), 201);
    await page.reload();
    await waitForCardCount(page, 1);
    assert.equal(await totalConversations(page), '1');
    await page.getByTestId('input-search').fill('guest first');
    await page.getByTestId(`text-match-${id}`).waitFor();
    await waitForCardCount(page, 1);
  } finally {
    if (id) await context.request.delete(`${baseURL}/api/conversations/${id}`);
    await context.close();
  }
});

/**
 * Reads the conversation total once the stats request has answered. The page
 * shows '–' until then, and the list can render first.
 */
async function totalConversations(page) {
  const total = page.getByTestId('text-total-conversations');
  await total.filter({ hasText: /\d/ }).waitFor();
  return total.textContent();
}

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

test('history search highlights matches, shows an empty state, clears, and pages', async () => {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
  });
  await context.addCookies([
    {
      name: '__Host-ft_auth',
      value: token,
      // Chrome refuses a secure cookie for an http URL, but sends it to localhost.
      url: baseURL.replace(/^http:/, 'https:'),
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
    assert.equal(await totalConversations(page), String(TOTAL));
    await page.getByTestId('button-load-more').waitFor();

    const search = page.getByTestId('input-search');

    // A unique word returns only its conversation, with the match highlighted.
    await search.fill(UNIQUE_WORD);
    await page.getByTestId(`text-match-${uniqueId}`).waitFor();
    await waitForCardCount(page, 1);
    assert.equal(
      await cards(page).first().getAttribute('data-testid'),
      `card-conversation-${uniqueId}`,
    );
    const marks = page.getByTestId(`text-match-${uniqueId}`).locator('mark');
    assert.ok((await marks.count()) >= 1, 'match line has a <mark>');
    for (const text of await marks.allTextContents())
      assert.equal(text.toLowerCase(), UNIQUE_WORD);
    assert.equal(await page.getByTestId('button-load-more').count(), 0);

    // A nonsense word shows the empty state.
    await search.fill(`zz${run}nothingmatches`);
    await page.getByTestId('text-search-empty').waitFor();
    assert.equal(await cards(page).count(), 0);

    // The clear button restores the full list.
    await page.getByTestId('button-clear-search').click();
    assert.equal(await search.inputValue(), '');
    await waitForCardCount(page, PAGE_SIZE);
    assert.equal(await page.getByTestId('text-search-empty').count(), 0);
    assert.equal(await page.getByTestId('button-clear-search').count(), 0);
    await page.getByTestId('button-load-more').click();
    await waitForCardCount(page, TOTAL);
    assert.equal(await page.getByTestId('button-load-more').count(), 0);

    // More than one page of matches loads the rest via 더 보기.
    await search.fill(PAGED_WORD);
    await page
      .getByTestId(`card-conversation-${uniqueId}`)
      .waitFor({ state: 'detached' });
    await waitForCardCount(page, PAGE_SIZE);
    const more = page.getByTestId('button-load-more');
    await more.waitFor();
    assert.equal(await more.textContent(), '더 보기');
    await more.click();
    await waitForCardCount(page, PAGED_COUNT);
    await more.waitFor({ state: 'detached' });
    const shown = await cards(page).evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid')),
    );
    assert.equal(new Set(shown).size, PAGED_COUNT, 'no card repeated');
    // Every result shows its highlighted match line.
    assert.equal(
      (await page.locator('[data-testid^="text-match-"] mark').count()) >=
        PAGED_COUNT,
      true,
    );

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
