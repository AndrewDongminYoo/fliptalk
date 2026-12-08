# Architecture decisions

## Identity and conversation ownership

Signing in is optional.
Guests translate and keep history tied to their browser.

- Guest owner: an anonymous, signed, httpOnly `ft_sid` cookie (needs `SESSION_SECRET`) maps to `conversations.owner_id`.
- Account owner: a database-backed session in the `__Host-ft_auth` cookie maps to `conversations.user_id`.
  The `auth_sessions` table stores only the SHA-256 of the opaque token; sessions expire after 30 days and can be revoked.
  A conversation row has at most one of the two owners (check constraint); legacy rows with both NULL are unreachable and never claimed.
- The server resolves the account first, then the guest cookie.
  An expired or forged account cookie makes conversation routes return 401 `session_expired`; it never falls back to the guest.
  Only `/api/auth/session` and logout clear it.
- On the client, a failed session lookup stays "unknown", never "guest": the cookie may still be valid, and a guest-labelled screen would show or write account data.
- The guest cookie is issued only when a conversation is created for a cookie-less visitor.
  The first screen sends several requests at once; issuing the cookie on each of them gives each a different id and orphans the new conversation.
- The first visit uses `POST /api/auth/session`, which reports the identity and creates the first conversation under it in one request.
  It runs only on the conversation screen (the history and account pages also look up the session) and never for an expired account cookie.
  The client discards the returned conversation unless the identity stored in the browser matches the confirmed one; do not replace this with a separate parallel GET, which could resolve under a different cookie.
- Guest history moves to an account only through `POST /api/auth/import-guest-history` with `consent: true` and the CSRF token.
- `POST /api/auth/logout-all` revokes every session of the account.
  `DELETE /api/auth/account` (CSRF token and `confirm: true`) deletes the user, its sessions and its conversations; guest rows stay.
  Logout, import, logout-all and account deletion require a trusted `Origin` header; a missing `Origin` is rejected.
- `GET /api/auth/sessions` lists live sessions with a coarse browser and OS label, never the raw User-Agent.
  `DELETE /api/auth/sessions/:id` revokes another session of the same account; the current session returns 400 (use logout).
- The client `AuthProvider` clears the query cache, pending mutations and the remembered conversation, and remounts pages, on any identity change, including one from another tab.
- Every new owned-data endpoint must filter by the resolved owner.

## Translation

- The API server proxies Azure AI Translator, so the key never reaches a client.
  See `artifacts/api-server/src/lib/translator.ts` and `docs/plans/2026-12-08-azure-translator-and-fly-migration.md`.
- Every screen that shows a translation shows the localized machine translation notice (Microsoft Product Terms, Translation Attribution).
- `/api/translate/check` is rate limited in memory per session and per IP, and by a global daily character cap (`TRANSLATE_DAILY_CHAR_CAP`, default 200k).
  `/api/translation/status` never exposes provider usage numbers.

## UI languages

- Every selectable translation language has its own complete set of UI labels (`lib/shared/src/i18n.ts` and `lib/shared/src/i18n/`).
  Do not cover only the most-used languages.
- Simplified and Traditional Chinese have separate catalogs; Arabic panels are right-to-left.
- Do not keep catalogs for languages that cannot be selected.

## Database

- Schema changes are additive; roll them out with `pnpm --filter @workspace/db run push` and never reset data.
- A new database needs `CREATE EXTENSION IF NOT EXISTS pg_trgm` before the first push (history search uses trigram indexes).
