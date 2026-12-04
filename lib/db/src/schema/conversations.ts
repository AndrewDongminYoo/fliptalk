import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';

export const conversationsTable = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    // Opaque device-session id of the owner; every query is scoped by it.
    // Legacy rows created before ownership existed have NULL and are unreachable.
    ownerId: text('owner_id'),
    title: text('title'),
    topLang: text('top_lang').notNull(),
    bottomLang: text('bottom_lang').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('conversations_owner_idx').on(t.ownerId, t.updatedAt)],
);

export const messagesTable = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversationsTable.id, { onDelete: 'cascade' }),
    speaker: text('speaker', { enum: ['top', 'bottom'] }).notNull(),
    originalText: text('original_text').notNull(),
    translatedText: text('translated_text').notNull(),
    sourceLang: text('source_lang').notNull(),
    targetLang: text('target_lang').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

export type Conversation = typeof conversationsTable.$inferSelect;
export type Message = typeof messagesTable.$inferSelect;
