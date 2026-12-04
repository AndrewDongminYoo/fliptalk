import { Router, type IRouter } from 'express';
import { and, asc, desc, eq, sql, inArray } from 'drizzle-orm';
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
  ListConversationsResponse,
  UpdateConversationBody,
  UpdateConversationParams,
  UpdateConversationResponse,
} from '@workspace/api-zod';
import { getOwnerId, persistOwnerCookie } from '../middlewares/session';

const router: IRouter = Router();

const owned = (ownerId: string, id: number) =>
  and(eq(conversationsTable.id, id), eq(conversationsTable.ownerId, ownerId));

router.get('/conversations', async (req, res): Promise<void> => {
  const ownerId = getOwnerId(req);
  const convs = await db
    .select()
    .from(conversationsTable)
    .where(eq(conversationsTable.ownerId, ownerId))
    .orderBy(desc(conversationsTable.updatedAt));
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
  const countMap = new Map(counts.map((c) => [c.conversationId, c.count]));
  const lastMap = new Map(lasts.map((m) => [m.conversationId, m]));
  res.json(
    ListConversationsResponse.parse(
      convs.map((c) => ({
        ...c,
        messageCount: countMap.get(c.id) ?? 0,
        lastMessage: lastMap.get(c.id) ?? null,
      })),
    ),
  );
});

router.post('/conversations', async (req, res): Promise<void> => {
  const parsed = CreateConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [conv] = await db
    .insert(conversationsTable)
    .values({
      ownerId: getOwnerId(req),
      topLang: parsed.data.topLang,
      bottomLang: parsed.data.bottomLang,
      title: parsed.data.title ?? null,
    })
    .returning();
  persistOwnerCookie(req, res);
  res.status(201).json(CreateConversationResponse.parse(conv));
});

router.get('/conversations/stats', async (req, res): Promise<void> => {
  const ownerId = getOwnerId(req);
  const [convCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversationsTable)
    .where(eq(conversationsTable.ownerId, ownerId));
  const [msgCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messagesTable)
    .innerJoin(
      conversationsTable,
      eq(messagesTable.conversationId, conversationsTable.id),
    )
    .where(eq(conversationsTable.ownerId, ownerId));
  const pairs = await db
    .select({
      topLang: conversationsTable.topLang,
      bottomLang: conversationsTable.bottomLang,
      count: sql<number>`count(*)::int`,
    })
    .from(conversationsTable)
    .where(eq(conversationsTable.ownerId, ownerId))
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
  const [conv] = await db
    .select()
    .from(conversationsTable)
    .where(owned(getOwnerId(req), params.data.id));
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const messages = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conv.id))
    .orderBy(asc(messagesTable.createdAt), asc(messagesTable.id));
  res.json(GetConversationResponse.parse({ ...conv, messages }));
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
    .where(owned(getOwnerId(req), params.data.id))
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
    .where(owned(getOwnerId(req), params.data.id))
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
  const [conv] = await db
    .update(conversationsTable)
    .set({ updatedAt: new Date() })
    .where(owned(getOwnerId(req), params.data.id))
    .returning();
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const [msg] = await db
    .insert(messagesTable)
    .values({ conversationId: conv.id, ...parsed.data })
    .returning();
  res.status(201).json(AddMessageResponse.parse(msg));
});

export default router;
