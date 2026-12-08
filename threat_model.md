# Threat Model

## Project Overview

"마주보기 번역" (Face-to-face translator) is a pnpm monorepo.
Two people share one device; the screen is split and each side drafts speech or text, checks a back-translation in their own language, and sends it when the meaning is right.
Only speaker-approved messages are saved to a conversation history.

Tech stack:

- **API server** (`artifacts/api-server`): Express 5, TypeScript, Drizzle ORM over PostgreSQL. Proxies Azure AI Translator requests, stores conversations and messages, and runs optional Google and Sign in with Apple authentication. This is the only server-side trust boundary. Mounted under `/api`.
- **Frontend** (`artifacts/face-translate`): React + Vite SPA, served in production by `server.mjs` (static files plus the `/privacy` page). Uses the browser Web Speech API for input.
- **Mobile app** (`artifacts/mobile`): Expo React Native client communicating with `artifacts/api-server` over HTTPS using `Authorization: Bearer` and `X-Guest-Token`.
- **Mockup sandbox** (`artifacts/mockup-sandbox`): design-only canvas, dev tooling. Not production-reachable.
- **Shared libs** (`lib/db`, `lib/api-zod`, `lib/api-spec`, `lib/api-client-react`): schema, OpenAPI spec, generated Zod validators and client hooks.

Secrets: `AZURE_TRANSLATOR_KEY`, `DATABASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_IDS`.
All of them are read from the server environment and never sent to the browser or mobile client.

## Assets

- **Conversation history**: `conversations` and `messages` rows that hold the original and translated text of private face-to-face conversations. This is personal and sensitive content.
- **Accounts**: `users` rows from Google or Apple sign-in (issuer, subject, email, name, picture URL) and `auth_sessions` rows (hash of the session token, the sign-in User-Agent, timestamps).
- **Translator quota**: the Azure AI Translator key (F0 tier) carries a shared monthly character allowance. `/api/translate` spends it on behalf of the operator; when it is used up, Azure refuses further requests (403001) instead of charging, so exhaustion is a denial of service for all users, not a cost.
- **Application secrets**: listed above.

## Trust Boundaries

- **Public deployment**: the published deployment has no password gate, so every route is reachable from the internet.
- **Browser / Mobile → API**: every request crosses this boundary. The server identifies the caller as one of two owners. The OpenAPI spec declares cookie and header security schemes (`accountSession`, `bearerAuth`, `guestSession`, `guestToken`) and marks which operations are public, which accept either owner, and which require an account:
  - Guest (web): an anonymous id in the signed, httpOnly `ft_sid` cookie (signed with `SESSION_SECRET`). The cookie is issued only when a guest creates a conversation.
  - Guest (mobile): an HMAC-SHA256 signed `X-Guest-Token` header (`<uuid>.<sig>`, signed with `SESSION_SECRET`), issued on the same guest conversation creation path and stored in device secure storage.
  - Account (web): an opaque random token in the `__Host-ft_auth` cookie.
  - Account (mobile): the same opaque random session token sent in `Authorization: Bearer <token>`. The database stores only its SHA-256 hash. Sessions expire after 30 days and can be revoked.
  - Both web cookies are `Secure`, `HttpOnly` and `SameSite=Lax`.
- **API → Google**: OIDC authorization code flow with PKCE, `state` and `nonce`, using the `openid`, `email` and `profile` scopes only. Mobile Google sign-in restricts `redirect_uri` to an explicit allowlist (`fliptalk://auth/callback` or `ALLOWED_MOBILE_REDIRECT_URIS`), returns a short-lived single-use opaque code, and requires a matching PKCE `codeVerifier` at `POST /api/auth/mobile/exchange`.
- **API → Apple**: `POST /api/auth/apple/mobile` verifies Apple identity tokens against Apple's JWKS (`https://appleid.apple.com/auth/keys`), checking issuer, `APPLE_CLIENT_IDS` audience, expiry, and SHA-256 `nonce`, and records each consumed token hash until expiry to prevent replay.
- **API → Azure AI Translator**: server-side calls with the secret key. Text translation does not store the submitted text.
- **API → PostgreSQL**: Drizzle ORM with parameterized queries.

## Controls

- **Ownership**: every conversation query filters by the resolved owner (`user_id` for accounts, `owner_id` for guests). A row has at most one owner. Rows of another owner return 404. Rows with no owner are unreachable.
- **Expired sessions**: an expired, revoked or forged account cookie or `Authorization: Bearer` token makes conversation routes return 401 `session_expired` instead of falling back to the guest identity.
- **CSRF**: state-changing requests with a foreign `Origin` header are rejected (including Bearer requests). Cookie-authenticated logout, logout of all devices, single-session revocation, account deletion and guest-history import require a per-session CSRF token, and sensitive routes require a trusted `Origin` header. Native mobile `Authorization: Bearer` requests do not rely on ambient browser cookies and omit `csrfToken` while still requiring explicit `consent: true` / `confirm: true`.
- **Check-to-save binding and idempotency**: `POST /api/translate/check` issues a short-lived HMAC-signed `checkToken` bound to the caller's owner key, language pair, `originalText` and `translatedText`. When supplied to `POST /api/conversations/:id/messages`, tampering or expiry returns 400 `invalid_check_token`. Repeating a save with the same `(conversationId, idempotencyKey)` returns the existing message with HTTP 200 without duplicating rows or double-counting against the 500-message cap.
- **CORS**: only the project's own domains (`REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN`, optional `ALLOWED_ORIGINS`) receive CORS headers.
- **Rate limits** (in memory, `artifacts/api-server/src/middlewares/rateLimit.ts`): a general per-IP request limit, per-session and per-IP translation limits by requests and characters, a global daily character cap (`TRANSLATE_DAILY_CHAR_CAP`), and a per-IP limit on Google sign-in starts.
- **Input limits**: request bodies are capped at 100 KB, and `/api/translate` accepts at most 5000 characters per request. A saved message's `originalText` is at most 5000 characters (the translation input limit) and its `translatedText` at most 20000 characters (translations can be longer than their source); longer text is rejected with 400. The largest valid message still fits the 100 KB body limit.
- **Count limits**: a conversation holds at most 500 messages; adding another returns 409 `conversation_full`. An account keeps at most 50 live sessions; signing in on another device revokes the least recently used ones. The conversation list returns the 100 most recently updated conversations.
- **Data minimization**: `/api/translation/status` does not expose provider usage. `/api/auth/sessions` returns a coarse browser/OS label, never the raw User-Agent. Request logs omit query strings.
- **Account deletion**: `DELETE /api/auth/account` deletes the user, the user's sessions, and the account's conversations and messages.
- **Cleanup**: expired and revoked sessions and expired login attempts are pruned hourly and when a sign-in starts.

## Residual Risks

- **No outer gate**: the controls above are the only protection for every route. Guests can translate without signing in, so the translation rate limits and the daily character cap are what bound use of the monthly translator allowance.
- **Rate limits are per instance**: the counters live in process memory and reset on restart. The deployment target is `autoscale`, so each instance enforces its own limits, and the effective global translation cap grows with the instance count.
- **Bearer cookies**: whoever holds a guest `ft_sid` cookie owns that guest history. Guest history has no other recovery or revocation path.
- **Storage growth**: each message is bounded by the text limits above and each conversation by 500 messages, but the number of conversations per owner is deliberately not capped. A per-owner cap would not bound total storage, because owners are free to create: clearing the `ft_sid` cookie gives a new guest owner, and any Google account can sign in. It would also block heavy legitimate users from starting a conversation until they delete old ones. What bounds how fast one client can write is the general per-IP request limit (600 requests per minute per instance). Saving a message does not require a translation, so the translation limits do not apply to it.

## Scan Anchors

- Production entry points: `artifacts/api-server/src/routes/{auth,conversations,translation,health}.ts`, mounted via `routes/index.ts` under `/api` in `app.ts`; `artifacts/face-translate/server.mjs`.
- Highest-risk areas: `routes/auth.ts` (OIDC callback, session issue and revocation, account deletion), `middlewares/session.ts` (owner resolution), `routes/conversations.ts` (owner-scoped CRUD), `routes/translation.ts` (translator proxy).
- Dev-only, ignore unless proven reachable: `artifacts/mockup-sandbox`, generated code in `lib/api-zod` and `lib/api-client-react`, `artifacts/api-server/tests`, `artifacts/api-server/scripts`.
