# Threat Model

## Project Overview

"마주보기 번역" (Face-to-face translator) is a pnpm monorepo. Two people share one device; the screen is split and each side drafts speech that is translated live via DeepL. Only speaker-approved messages are saved to a shared conversation history.

Tech stack:

- **API server** (`artifacts/api-server`): Express 5, TypeScript, Drizzle ORM over PostgreSQL. Proxies DeepL translation and stores conversations/messages. This is the only server-side trust boundary. Runs on port 5000, mounted under `/api`.
- **Frontend** (`artifacts/face-translate`): React + Vite SPA. Uses browser Web Speech API for input; calls the API server for translation and history.
- **Mockup sandbox** (`artifacts/mockup-sandbox`): design-only canvas, dev tooling. Not production-reachable.
- **Shared libs** (`lib/db`, `lib/api-zod`, `lib/api-spec`, `lib/api-client-react`): schema, OpenAPI-generated Zod validators and client hooks.

Secrets: `DEEPL_API_KEY` (server-only, never sent to browser — correct), `DATABASE_URL`.

## Assets

- **Conversation history** — stored `conversations` and `messages` rows containing the original and translated text of private face-to-face conversations. This is personal/sensitive content (PII, private speech). All rows live in one shared datastore with no owner/tenant/device column.
- **DeepL API quota/key** — the DeepL key is a metered, billable third-party credential. The `/api/translate` endpoint spends quota on behalf of the operator.
- **Application secrets** — `DEEPL_API_KEY`, `DATABASE_URL`.

## Trust Boundaries

- **Browser → API** — all client requests cross this boundary. There is currently NO authentication, authorization, session, or API key on any `/api` route. The client is untrusted but fully trusted by the server.
- **API → DeepL** — server calls DeepL with the secret key. Correctly server-side; key is never exposed to the client.
- **API → PostgreSQL** — Drizzle ORM with parameterized queries; no raw SQL string concatenation observed. SQL injection surface is low.

## Scan Anchors

- Production entry points: `artifacts/api-server/src/routes/{conversations,translation,health}.ts`, mounted via `routes/index.ts` under `/api` in `app.ts`.
- Highest-risk area: `routes/conversations.ts` (full CRUD with no auth), `routes/translation.ts` (`/translate` DeepL proxy).
- Public vs authenticated: EVERYTHING is public/unauthenticated. There is no auth layer, no user model, no session.
- Validation: input validated by generated Zod schemas in `lib/api-zod` (`TranslateTextBody.text` max 5000; message/conversation text fields have min but mostly no max).
- Dev-only, ignore unless proven reachable: `artifacts/mockup-sandbox`, `lib/*` generated `.gen`/templates, `.local/skills/**` templates.

## Threat Categories

### Information Disclosure / Broken Access Control (primary)

Every conversation endpoint is unauthenticated. `GET /api/conversations` lists all conversations across all users with last-message previews; `GET /api/conversations/:id` returns full message history. IDs are sequential `serial` integers, trivially enumerable. Any unauthenticated internet user can read every pair's private conversation content. The data store has no device/user/tenant scoping, so there is no isolation between different users of the same deployment. Required guarantee: sensitive conversation data must be scoped to an authenticated owner/device and not exposed to arbitrary callers.

### Tampering / Destruction

`PATCH /api/conversations/:id`, `DELETE /api/conversations/:id`, and `POST /api/conversations/:id/messages` are unauthenticated. Any caller can modify titles/languages, inject arbitrary messages into any conversation, or delete any conversation (cascading-deletes all its messages). Required guarantee: writes/deletes must require authorization bound to the resource owner.

### Denial of Service / Resource (financial) abuse

`POST /api/translate` is unauthenticated and unthrottled, and spends the operator's metered DeepL quota (up to 5000 chars/request). An attacker can exhaust the DeepL character limit or incur cost. CORS is wildcard-open, so any web origin can also drive these requests from victims' browsers. Required guarantee: metered third-party proxies must be rate-limited and/or authenticated.

### Spoofing

No authentication exists, so there is no identity to spoof — but equally, there is no way to attribute or restrict any action. Introducing auth is the mitigation for all of the above.
