import { Router, type IRouter, type Request, type Response } from 'express';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db, conversationsTable, messagesTable } from '@workspace/db';
import {
  AddMessageBody,
  AddMessageParams,
  AddMessageResponse,
  CreateConversationBody,
  CreateConversationResponse,
  DeleteConversationParams,
  GetConversationParams,
  GetConversationResponse,
  GetConversationStatsResponse,
  ListConversationsQueryParams,
  ListConversationsResponse,
  UpdateConversationBody,
  UpdateConversationParams,
  UpdateConversationResponse,
} from '@workspace/api-zod';
import {
  getOwner,
  persistOwnerCookie,
  privateNoStore,
  quotaKey,
  rejectExpiredSession,
  type Owner,
} from '../middlewares/session';
import { verifyCheckToken } from '../lib/checkToken';

/** Bounds declared as `maxItems` in lib/api-spec/openapi.yaml; keep in sync. */
export const MAX_LISTED_CONVERSATIONS = 100;
export const MAX_MESSAGES_PER_CONVERSATION = 500;
/** maxLength of the `q` search parameter in the OpenAPI spec; keep in sync. */
export const MAX_SEARCH_LENGTH = 100;

const router: IRouter = Router();
router.use('/conversations', privateNoStore, rejectExpiredSession);

/**
 * Every conversation query is scoped by this filter. Account rows are matched
 * by user id; guest rows by the guest id *and* the absence of an account, so a
 * row can never be reachable by both. Legacy rows (both NULL) match neither.
 */
const ownedBy = (owner: Owner) =>
  owner.kind === 'user'
    ? eq(conversationsTable.userId, owner.userId)
    : and(
        eq(conversationsTable.ownerId, owner.ownerId),
        isNull(conversationsTable.userId),
      );

const owned = (owner: Owner, id: number) =>
  and(eq(conversationsTable.id, id), ownedBy(owner));

// Empty active conversations remain addressable, but are not history.
const hasMessages = exists(
  db
    .select({ one: sql`1` })
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conversationsTable.id)),
);

/**
 * A conversation with its approved messages in chronological order, or null
 * when `owner` does not own it. Also used by the session lookup, which returns
 * the remembered conversation together with the identity.
 */
export async function loadOwnedConversation(owner: Owner, id: number) {
  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(owned(owner, id));
  if (!conv) return null;
  const messages = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conv.id))
    .orderBy(asc(messagesTable.createdAt), asc(messagesTable.id))
    .limit(MAX_MESSAGES_PER_CONVERSATION);
  return { ...conv, messages };
}

/**
 * Ordering key for paging. JSON dates only carry milliseconds while Postgres
 * stores microseconds, so both ORDER BY and the cursor comparison use the
 * millisecond-truncated value; otherwise rows sharing a millisecond could be
 * skipped or repeated across pages.
 */
const updatedAtMs = sql`date_trunc('milliseconds', ${conversationsTable.updatedAt})`;

type ListCursor = { updatedAt: Date; id: number };

function parseListCursor(
  query: Record<string, unknown>,
): { ok: true; cursor: ListCursor | null } | { ok: false; error: string } {
  const rawAt = query['beforeUpdatedAt'];
  const rawId = query['beforeId'];
  if (rawAt === undefined && rawId === undefined)
    return { ok: true, cursor: null };
  if (typeof rawAt !== 'string' || typeof rawId !== 'string')
    return {
      ok: false,
      error: 'beforeUpdatedAt and beforeId must be sent together, once each',
    };
  const updatedAt = new Date(rawAt);
  if (Number.isNaN(updatedAt.getTime()))
    return { ok: false, error: 'beforeUpdatedAt must be an ISO date-time' };
  const ids = ListConversationsQueryParams.pick({ beforeId: true }).safeParse({
    beforeId: rawId,
  });
  const id = ids.success ? ids.data.beforeId : undefined;
  if (id === undefined || id < 1 || id > 2147483647)
    return { ok: false, error: 'beforeId must be a positive integer' };
  return { ok: true, cursor: { updatedAt, id } };
}

function parseSearch(
  query: Record<string, unknown>,
): { ok: true; q: string | null } | { ok: false; error: string } {
  const raw = query['q'];
  if (raw === undefined) return { ok: true, q: null };
  if (typeof raw !== 'string')
    return { ok: false, error: 'q must be sent at most once' };
  if (raw.length > MAX_SEARCH_LENGTH)
    return {
      ok: false,
      error: `q must be at most ${MAX_SEARCH_LENGTH} characters`,
    };
  const q = raw.trim();
  return { ok: true, q: q || null };
}

/** ILIKE pattern matching `q` literally anywhere (escapes %, _ and backslash). */
const containsPattern = (q: string) =>
  `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

const messageMatches = (pattern: string) =>
  or(
    ilike(messagesTable.originalText, pattern),
    ilike(messagesTable.translatedText, pattern),
  );

router.get('/conversations', async (req, res): Promise<void> => {
  const parsedCursor = parseListCursor(req.query);
  if (!parsedCursor.ok) {
    res.status(400).json({ error: parsedCursor.error });
    return;
  }
  const parsedSearch = parseSearch(req.query);
  if (!parsedSearch.ok) {
    res.status(400).json({ error: parsedSearch.error });
    return;
  }
  const { cursor } = parsedCursor;
  const pattern = parsedSearch.q ? containsPattern(parsedSearch.q) : null;
  const owner = getOwner(req);
  const filters: (SQL | undefined)[] = [ownedBy(owner), hasMessages];
  if (cursor)
    filters.push(
      sql`(${updatedAtMs}, ${conversationsTable.id}) < (${cursor.updatedAt.toISOString()}::timestamptz, ${cursor.id})`,
    );
  if (pattern)
    filters.push(
      or(
        ilike(conversationsTable.title, pattern),
        exists(
          db
            .select({ one: sql`1` })
            .from(messagesTable)
            .where(
              and(
                eq(messagesTable.conversationId, conversationsTable.id),
                messageMatches(pattern),
              ),
            ),
        ),
      ),
    );
  const convs = await db
    .select()
    .from(conversationsTable)
    .where(and(...filters))
    .orderBy(desc(updatedAtMs), desc(conversationsTable.id))
    .limit(MAX_LISTED_CONVERSATIONS);
  const ids = convs.map((c) => c.id);
  const counts = ids.length
    ? await db
        .select({
          conversationId: messagesTable.conversationId,
          count: sql<number>`count(*)::int`,
        })
        .from(messagesTable)
        .where(inArray(messagesTable.conversationId, ids))
        .groupBy(messagesTable.conversationId)
    : [];
  const lasts = ids.length
    ? await db
        .selectDistinctOn([messagesTable.conversationId])
        .from(messagesTable)
        .where(inArray(messagesTable.conversationId, ids))
        .orderBy(
          messagesTable.conversationId,
          desc(messagesTable.createdAt),
          desc(messagesTable.id),
        )
    : [];
  const firsts = ids.length
    ? await db
        .selectDistinctOn([messagesTable.conversationId], {
          conversationId: messagesTable.conversationId,
          speaker: messagesTable.speaker,
        })
        .from(messagesTable)
        .where(inArray(messagesTable.conversationId, ids))
        .orderBy(
          messagesTable.conversationId,
          asc(messagesTable.createdAt),
          asc(messagesTable.id),
        )
    : [];
  const matches =
    pattern && ids.length
      ? await db
          .selectDistinctOn([messagesTable.conversationId])
          .from(messagesTable)
          .where(
            and(
              inArray(messagesTable.conversationId, ids),
              messageMatches(pattern),
            ),
          )
          .orderBy(
            messagesTable.conversationId,
            desc(messagesTable.createdAt),
            desc(messagesTable.id),
          )
      : [];
  const countMap = new Map(counts.map((c) => [c.conversationId, c.count]));
  const lastMap = new Map(lasts.map((m) => [m.conversationId, m]));
  const firstMap = new Map(firsts.map((m) => [m.conversationId, m.speaker]));
  const matchMap = new Map(matches.map((m) => [m.conversationId, m]));
  res.json(
    ListConversationsResponse.parse(
      convs.map((c) => ({
        ...c,
        messageCount: countMap.get(c.id) ?? 0,
        lastMessage: lastMap.get(c.id) ?? null,
        firstSpeaker: firstMap.get(c.id) ?? null,
        ...(pattern ? { matchedMessage: matchMap.get(c.id) ?? null } : {}),
      })),
    ),
  );
});

/**
 * Inserts a conversation owned by the request's identity and, for a guest
 * without a cookie yet, issues the guest cookie in `res`. Also used by the
 * first session lookup, which starts the conversation together with the
 * identity it reports.
 */
export async function createOwnedConversation(
  req: Request,
  res: Response,
  input: { topLang: string; bottomLang: string; title?: string },
) {
  const owner = getOwner(req);
  const [conv] = await db
    .insert(conversationsTable)
    .values({
      ownerId: owner.kind === 'guest' ? owner.ownerId : null,
      userId: owner.kind === 'user' ? owner.userId : null,
      topLang: input.topLang,
      bottomLang: input.bottomLang,
      title: input.title ?? null,
    })
    .returning();
  if (owner.kind === 'guest') persistOwnerCookie(req, res);
  return conv!;
}

router.post('/conversations', async (req, res): Promise<void> => {
  const parsed = CreateConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const conv = await createOwnedConversation(req, res, parsed.data);
  res.status(201).json(CreateConversationResponse.parse(conv));
});

router.get('/conversations/stats', async (req, res): Promise<void> => {
  const owner = getOwner(req);
  const [convCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversationsTable)
    .where(and(ownedBy(owner), hasMessages));
  const [msgCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messagesTable)
    .innerJoin(
      conversationsTable,
      eq(messagesTable.conversationId, conversationsTable.id),
    )
    .where(ownedBy(owner));
  const pairs = await db
    .select({
      topLang: conversationsTable.topLang,
      bottomLang: conversationsTable.bottomLang,
      count: sql<number>`count(*)::int`,
    })
    .from(conversationsTable)
    .where(and(ownedBy(owner), hasMessages))
    .groupBy(conversationsTable.topLang, conversationsTable.bottomLang)
    .orderBy(desc(sql`count(*)`))
    .limit(5);
  res.json(
    GetConversationStatsResponse.parse({
      totalConversations: convCount?.n ?? 0,
      totalMessages: msgCount?.n ?? 0,
      topLanguagePairs: pairs,
    }),
  );
});

router.get('/conversations/:id', async (req, res): Promise<void> => {
  const params = GetConversationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const detail = await loadOwnedConversation(getOwner(req), params.data.id);
  if (!detail) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json(GetConversationResponse.parse(detail));
});

router.patch('/conversations/:id', async (req, res): Promise<void> => {
  const params = UpdateConversationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [conv] = await db
    .update(conversationsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(owned(getOwner(req), params.data.id))
    .returning();
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json(UpdateConversationResponse.parse(conv));
});

router.delete('/conversations/:id', async (req, res): Promise<void> => {
  const params = DeleteConversationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const deleted = await db
    .delete(conversationsTable)
    .where(owned(getOwner(req), params.data.id))
    .returning({ id: conversationsTable.id });
  if (deleted.length === 0) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.sendStatus(204);
});

router.post('/conversations/:id/messages', async (req, res): Promise<void> => {
  const params = AddMessageParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = AddMessageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { checkToken, idempotencyKey, ...messageFields } = parsed.data;
  const owner = getOwner(req);
  const ownerKey = quotaKey(req);
  // Lock the conversation row so concurrent adds cannot overshoot the cap.
  const result = await db.transaction(async (tx) => {
    const [conv] = await tx
      .select({ id: conversationsTable.id })
      .from(conversationsTable)
      .where(owned(owner, params.data.id))
      .for('update');
    if (!conv) return { status: 'missing' as const };
    if (idempotencyKey !== undefined) {
      const [existing] = await tx
        .select()
        .from(messagesTable)
        .where(
          and(
            eq(messagesTable.conversationId, conv.id),
            eq(messagesTable.idempotencyKey, idempotencyKey),
          ),
        );
      if (existing) return { status: 'duplicate' as const, msg: existing };
    }
    if (
      checkToken !== undefined &&
      !verifyCheckToken(checkToken, {
        ownerKey,
        sourceLang: messageFields.sourceLang,
        targetLang: messageFields.targetLang,
        originalText: messageFields.originalText,
        translatedText: messageFields.translatedText,
      })
    ) {
      return { status: 'invalid_check_token' as const };
    }
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(messagesTable)
      .where(eq(messagesTable.conversationId, conv.id));
    if ((count?.n ?? 0) >= MAX_MESSAGES_PER_CONVERSATION)
      return { status: 'full' as const };
    await tx
      .update(conversationsTable)
      .set({ updatedAt: new Date() })
      .where(eq(conversationsTable.id, conv.id));
    const [msg] = await tx
      .insert(messagesTable)
      .values({
        conversationId: conv.id,
        ...messageFields,
        idempotencyKey: idempotencyKey ?? null,
      })
      .returning();
    return { status: 'ok' as const, msg };
  });
  if (result.status === 'missing') {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  if (result.status === 'invalid_check_token') {
    res.status(400).json({
      error: 'Invalid or expired translation check token',
      code: 'invalid_check_token',
    });
    return;
  }
  if (result.status === 'full') {
    res.status(409).json({
      error: `This conversation already has ${MAX_MESSAGES_PER_CONVERSATION} messages; start a new conversation.`,
      code: 'conversation_full',
    });
    return;
  }
  res
    .status(result.status === 'duplicate' ? 200 : 201)
    .json(AddMessageResponse.parse(result.msg));
});

export default router;
