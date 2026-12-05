# Threat Model

## Project Overview

"마주보기 번역" (Face-to-face translator) is a pnpm monorepo.
Two people share one device; the screen is split and each side drafts speech that is translated live via DeepL.
Only speaker-approved messages are saved to a conversation history.

Tech stack:

- **API server** (`artifacts/api-server`): Express 5, TypeScript, Drizzle ORM over PostgreSQL. Proxies DeepL translation, stores conversations and messages, and runs optional Google sign-in. This is the only server-side trust boundary. Mounted under `/api`.
- **Frontend** (`artifacts/face-translate`): React + Vite SPA, served in production by `server.mjs` (static files plus the `/privacy` page). Uses the browser Web Speech API for input.
- **Mockup sandbox** (`artifacts/mockup-sandbox`): design-only canvas, dev tooling. Not production-reachable.
- **Shared libs** (`lib/db`, `lib/api-zod`, `lib/api-spec`, `lib/api-client-react`): schema, OpenAPI spec, generated Zod validators and client hooks.

Secrets: `DEEPL_API_KEY`, `DATABASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
All of them are read from the server environment and never sent to the browser.

## Assets

- **Conversation history**: `conversations` and `messages` rows that hold the original and translated text of private face-to-face conversations. This is personal and sensitive content.
- **Accounts**: `users` rows from Google sign-in (issuer, subject, email, name, picture URL) and `auth_sessions` rows (hash of the session token, the sign-in User-Agent, timestamps).
- **DeepL quota**: the DeepL key is a metered, billable credential. `/api/translate` spends quota on behalf of the operator.
- **Application secrets**: listed above.

## Trust Boundaries

- **Public deployment**: the published deployment has no password gate, so every route is reachable from the internet.
- **Browser → API**: every request crosses this boundary. The server identifies the caller as one of two owners. The OpenAPI spec declares both as cookie security schemes (`accountSession`, `guestSession`) and marks which operations are public, which accept either owner, and which require an account:
  - Guest: an anonymous id in the signed, httpOnly `ft_sid` cookie (signed with `SESSION_SECRET`). The cookie is issued only when a guest creates a conversation.
  - Account: an opaque random token in the `__Host-ft_auth` cookie. The database stores only its SHA-256 hash. Sessions expire after 30 days and can be revoked.
  - Both cookies are `Secure`, `HttpOnly` and `SameSite=Lax`.
- **API → Google**: OIDC authorization code flow with PKCE, `state` and `nonce`, using the `openid`, `email` and `profile` scopes only.
- **API → DeepL**: server-side calls with the secret key.
- **API → PostgreSQL**: Drizzle ORM with parameterized queries.

## Controls

- **Ownership**: every conversation query filters by the resolved owner (`user_id` for accounts, `owner_id` for guests). A row has at most one owner. Rows of another owner return 404. Rows with no owner are unreachable.
- **Expired sessions**: an expired, revoked or forged account cookie makes conversation routes return 401 `session_expired` instead of falling back to the guest identity.
- **CSRF**: state-changing requests with a foreign `Origin` header are rejected. Logout, logout of all devices, single-session revocation, account deletion and guest-history import also require a per-session CSRF token, and some of them require a trusted `Origin` header.
- **CORS**: only the project's own domains (`REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN`, optional `ALLOWED_ORIGINS`) receive CORS headers.
- **Rate limits** (in memory, `artifacts/api-server/src/middlewares/rateLimit.ts`): a general per-IP request limit, per-session and per-IP translation limits by requests and characters, a global daily character cap (`TRANSLATE_DAILY_CHAR_CAP`), and a per-IP limit on Google sign-in starts.
- **Input limits**: request bodies are capped at 100 KB, and `/api/translate` accepts at most 5000 characters per request. A saved message's `originalText` is at most 5000 characters (the translation input limit) and its `translatedText` at most 20000 characters (translations can be longer than their source); longer text is rejected with 400. The largest valid message still fits the 100 KB body limit.
- **Count limits**: a conversation holds at most 500 messages; adding another returns 409 `conversation_full`. An account keeps at most 50 live sessions; signing in on another device revokes the least recently used ones. The conversation list returns the 100 most recently updated conversations.
- **Data minimization**: `/api/translation/status` does not expose DeepL usage. `/api/auth/sessions` returns a coarse browser/OS label, never the raw User-Agent. Request logs omit query strings.
- **Account deletion**: `DELETE /api/auth/account` deletes the user, the user's sessions, and the account's conversations and messages.
- **Cleanup**: expired and revoked sessions and expired login attempts are pruned hourly and when a sign-in starts.

## Residual Risks

- **No outer gate**: the controls above are the only protection for every route. Guests can translate without signing in, so the translation rate limits and the daily character cap are what bound DeepL cost.
- **Rate limits are per instance**: the counters live in process memory and reset on restart. The deployment target is `autoscale`, so each instance enforces its own limits, and the effective global DeepL cap grows with the instance count.
- **Bearer cookies**: whoever holds a guest `ft_sid` cookie owns that guest history. Guest history has no other recovery or revocation path.
- **Storage growth**: each message is bounded by the text limits above and each conversation by 500 messages, but the number of conversations per owner is deliberately not capped. A per-owner cap would not bound total storage, because owners are free to create: clearing the `ft_sid` cookie gives a new guest owner, and any Google account can sign in. It would also block heavy legitimate users from starting a conversation until they delete old ones. What bounds how fast one client can write is the general per-IP request limit (600 requests per minute per instance). Saving a message does not require a translation, so the translation limits do not apply to it.

## Scan Anchors

- Production entry points: `artifacts/api-server/src/routes/{auth,conversations,translation,health}.ts`, mounted via `routes/index.ts` under `/api` in `app.ts`; `artifacts/face-translate/server.mjs`.
- Highest-risk areas: `routes/auth.ts` (OIDC callback, session issue and revocation, account deletion), `middlewares/session.ts` (owner resolution), `routes/conversations.ts` (owner-scoped CRUD), `routes/translation.ts` (DeepL proxy).
- Dev-only, ignore unless proven reachable: `artifacts/mockup-sandbox`, generated code in `lib/api-zod` and `lib/api-client-react`, `artifacts/api-server/tests`, `artifacts/api-server/scripts`.
