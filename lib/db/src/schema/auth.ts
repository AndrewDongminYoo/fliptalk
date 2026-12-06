import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * A Google account, keyed by the verified OpenID Connect issuer + subject.
 * Email/name/picture are display-only snapshots refreshed on each sign-in and
 * are never used for identity matching.
 */
export const usersTable = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    email: text('email'),
    name: text('name'),
    picture: text('picture'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex('users_issuer_subject_uq').on(t.issuer, t.subject)],
);

/**
 * Application sessions. Only a SHA-256 hash of the opaque cookie token is
 * stored, so a database read does not yield usable session cookies.
 */
export const authSessionsTable = pgTable(
  'auth_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: integer('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** Truncated User-Agent at sign-in; only used to label the device list. */
    userAgent: text('user_agent'),
    /** Approximate last use, refreshed at most every few minutes. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('auth_sessions_token_hash_uq').on(t.tokenHash),
    index('auth_sessions_user_idx').on(t.userId),
  ],
);

/**
 * Pending Google sign-in attempts. Each row is consumed exactly once by the
 * callback (DELETE ... RETURNING), is bound to the starting browser through a
 * hashed cookie value, and expires after a few minutes.
 */
export const authLoginAttemptsTable = pgTable(
  'auth_login_attempts',
  {
    stateHash: text('state_hash').primaryKey(),
    browserHash: text('browser_hash').notNull(),
    codeVerifier: text('code_verifier').notNull(),
    nonce: text('nonce').notNull(),
    returnTo: text('return_to').notNull(),
    mobileRedirectUri: text('mobile_redirect_uri'),
    mobileCodeChallenge: text('mobile_code_challenge'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('auth_login_attempts_expires_idx').on(t.expiresAt)],
);

/**
 * Short-lived, single-use exchange codes issued by the mobile Google OAuth
 * callback and redeemed once via PKCE at POST /api/auth/mobile/exchange.
 */
export const authMobileExchangeCodesTable = pgTable(
  'auth_mobile_exchange_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    codeChallenge: text('code_challenge').notNull(),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('auth_mobile_exchange_codes_expires_idx').on(t.expiresAt)],
);

/**
 * Single-use replay cache for verified Sign in with Apple identity tokens.
 * Each token hash is inserted atomically before issuing a session and pruned
 * after the JWT's expiry.
 */
export const authConsumedAppleTokensTable = pgTable(
  'auth_consumed_apple_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('auth_consumed_apple_tokens_expires_idx').on(t.expiresAt)],
);

export type User = typeof usersTable.$inferSelect;
export type AuthSession = typeof authSessionsTable.$inferSelect;
