import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usersTable } from './auth';

export const conversationsTable = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    // Exactly one of ownerId / userId identifies the owner:
    // - ownerId: opaque anonymous guest (device-session) id from the signed cookie.
    // - userId: Google account that owns the row (created signed in, or imported
    //   from a guest with explicit consent, which clears ownerId).
    // Legacy rows created before ownership existed have both NULL and are
    // unreachable; they are never claimed by an import.
    ownerId: text('owner_id'),
    userId: integer('user_id').references(() => usersTable.id, {
      onDelete: 'cascade',
    }),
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
  (t) => [
    index('conversations_owner_idx').on(t.ownerId, t.updatedAt),
    index('conversations_user_idx').on(t.userId, t.updatedAt),
    // Trigram index (pg_trgm) so history search's ILIKE '%q%' on titles can
    // use an index instead of scanning every conversation.
    index('conversations_title_trgm_idx').using(
      'gin',
      sql`${t.title} gin_trgm_ops`,
    ),
    check(
      'conversations_single_owner_ck',
      sql`${t.ownerId} IS NULL OR ${t.userId} IS NULL`,
    ),
  ],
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
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('messages_conversation_idx').on(t.conversationId, t.createdAt),
    uniqueIndex('messages_conv_idempotency_uq').on(
      t.conversationId,
      t.idempotencyKey,
    ),
    // Trigram indexes (pg_trgm) so history search's ILIKE '%q%' over message
    // text can use an index instead of scanning every message the owner has.
    index('messages_original_text_trgm_idx').using(
      'gin',
      sql`${t.originalText} gin_trgm_ops`,
    ),
    index('messages_translated_text_trgm_idx').using(
      'gin',
      sql`${t.translatedText} gin_trgm_ops`,
    ),
  ],
);

export type Conversation = typeof conversationsTable.$inferSelect;
export type Message = typeof messagesTable.$inferSelect;
