# 마주보기 번역 (Face-to-face translator)

Two people share one device lying between them; the screen is split top (rotated 180°) / bottom. After speech stops or Check is pressed, Azure AI Translator translates the draft and translates it back for the speaker to check. Only messages the speaker sends pass to the other side and into the chronological history.

- Requires secret `AZURE_TRANSLATOR_KEY` (Azure AI Translator, F0 tier) unless `TRANSLATOR_MODE=mock` is set in non-production. `TRANSLATOR_MODE=mock` fails fast in `NODE_ENV=production`. Optional `AZURE_TRANSLATOR_REGION` (regional resources only) and `AZURE_TRANSLATOR_ENDPOINT`. Every screen that shows a translation must show the localized machine translation notice (Microsoft Product Terms, Translation Attribution).
- Speech input uses the browser Web Speech API (client-side); translation is proxied through the API server so the key never reaches the browser.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only; needs the `pg_trgm` extension first: `CREATE EXTENSION IF NOT EXISTS pg_trgm`, which the post-merge script runs)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`)
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

- Optional Google accounts (OIDC via `openid-client`, server-side auth code + PKCE + nonce + state). Signing in is never required: guests translate and keep browser-local history.
  - Guest owner: anonymous signed httpOnly `ft_sid` cookie (needs `SESSION_SECRET`) → `conversations.owner_id`.
  - Account owner: DB-backed session (`auth_sessions`, only sha256 of the opaque token stored, 30-day expiry, revocable) in cookie `__Host-ft_auth` → `conversations.user_id`. A row has at most one of the two (check constraint); legacy rows with both NULL are unreachable and never claimed.
  - Server resolves the account first, then the guest cookie. An expired/forged account cookie makes conversation routes return 401 `session_expired` (no silent guest fallback); only `/api/auth/session` and logout clear it. A first visit with nothing remembered uses `POST /api/auth/session`, which reports the identity and creates the first conversation under it in one request (nothing is created for an expired cookie).
  - Guest → account import happens only via `POST /api/auth/import-guest-history` with `consent: true` + CSRF token; logout and import also require same-origin `Origin`.
  - `POST /api/auth/logout-all` revokes every session of the account; `DELETE /api/auth/account` (CSRF + `confirm: true`) deletes the user, sessions and account conversations/messages (guest rows untouched). Both strictly require a trusted `Origin` header (missing Origin is rejected).
  - `GET /api/auth/sessions` lists the account's live sessions (coarse browser/OS label parsed from the sign-in User-Agent, created time, throttled `last_seen_at`, `current` flag; raw UA never returned). `DELETE /api/auth/sessions/:id` (trusted `Origin` + CSRF) revokes one other session of the same account; the current session returns 400 (use logout), others' sessions 404.
  - Client `AuthProvider` clears React Query cache, mutations, remembered conversation id and remounts pages on any identity change (incl. other tabs via `storage` event).
- Schema changes are additive; roll out with `pnpm --filter @workspace/db run push` (never reset data).
- CORS is restricted to the project's own domains (`REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN`, optional `ALLOWED_ORIGINS`).
- `/api/translate` is rate limited in memory per session, per IP, and by a global daily character cap (`TRANSLATE_DAILY_CHAR_CAP`, default 200k). `/api/translation/status` never exposes provider usage numbers.

## Google sign-in setup

1. Google Cloud Console → APIs & Services → OAuth consent screen: External, app name "마주보기 번역", scopes `openid`, `email`, `profile` only.
2. Credentials → Create OAuth client ID → Web application. Authorized redirect URIs (exact):
   - Development: `https://<REPLIT_DEV_DOMAIN>/api/auth/google/callback`
   - Deployed: `https://flip-talk.donminzzi.kr/api/auth/google/callback` (canonical custom domain) and `https://flip-talk-translator.replit.app/api/auth/google/callback` (old address, kept registered)
3. Add secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` through the workspace Secrets tool.
4. Env `AUTH_PUBLIC_ORIGIN` (production: `https://flip-talk.donminzzi.kr`) pins the canonical origin used for the redirect URI; otherwise the deployment's first `REPLIT_DOMAINS` entry (production) or `REPLIT_DEV_DOMAIN` (development) is used. Sign-in starts on another host are redirected to it.

- Status (2026-12-05): secrets added; Google accepts the client and both the dev and `flip-talk-translator.replit.app` redirect URIs (unregistered URIs get Google's error page). Cancel → `/account?auth_error=cancelled` verified via callback. The owner confirmed on the published site that a real Google account signs in, history syncs to a second browser, and sign-out returns to guest.
- Temporary task/fork previews have their own `*.replit.dev` domain that is not registered with Google, so Google sign-in there fails with `redirect_uri_mismatch`. Test on the main workspace preview or the published site, or temporarily add that preview's callback URI in Google Cloud Console.
- Consent screen URLs (Google Cloud Console → OAuth consent screen → Branding): home page `https://flip-talk.donminzzi.kr/`, privacy policy `https://flip-talk.donminzzi.kr/privacy`, terms of service `https://flip-talk.donminzzi.kr/terms`. Both legal pages are static files (`public/privacy.html`, `public/terms.html`) served at their clean URLs by `server.mjs` and a dev middleware in `vite.config.ts`; no JS/API needed. Keep them accurate when data collection or features change.
- Terms of service status (2026-12-05): draft (GitHub #5). The owner still needs to review the legal text, remove the draft notice, and enter the terms URL under Branding before closing the issue.
- Consent screen status (2026-12-05): **In production** (published by the owner, audience External). Home page and privacy policy URLs are set under Branding; the owner confirmed a Google account not on the test-user list can sign in on the published site. Basic scopes only, so no Google verification needed — adding any new scope would require re-review.
- Canonical domain (2026-12-05, owner's decision): `flip-talk.donminzzi.kr`. Production env `AUTH_PUBLIC_ORIGIN=https://flip-talk.donminzzi.kr`. In a published deployment the web server (`server.mjs`) permanently redirects (301) every page on the deployment's other own domains (other `REPLIT_DOMAINS` entries, i.e. `flip-talk-translator.replit.app`) to the same path on the custom domain; unknown hosts are never redirected. Guest history saved under the old address's cookie is not reachable on the new domain (accepted by the owner). Canonical URL, social previews, legal pages, robots and sitemap use the custom domain.
- Without the secrets, `/account` shows "아직 준비 중" and `/api/auth/google/start` redirects back with `auth_error=unconfigured`; translation is unaffected.
- Redirect URI checks: the api-server test suite pins the `redirect_uri` that `/api/auth/google/start` sends to `accounts.google.com` for dev, production (first `REPLIT_DOMAINS` entry, also when started from a custom domain), `AUTH_PUBLIC_ORIGIN` and the flip-talk.donminzzi.kr custom-domain configurations. To ask Google whether an address is actually registered, run `pnpm --filter @workspace/api-server run check:google-redirect -- https://flip-talk.donminzzi.kr` (no argument = the origin from the current environment; needs `GOOGLE_CLIENT_ID`). Run it after changing domains or adding a custom domain; it fails with the exact address to add in Google Cloud Console.
- Automatic check after publishing: in a published deployment (`REPLIT_DEPLOYMENT=1`) the API server runs the same check at startup and then daily for every production domain (all `REPLIT_DOMAINS` entries, i.e. the replit.app domain plus custom domains, and `AUTH_PUBLIC_ORIGIN`). Results appear in the deployment logs as `Google sign-in redirect check: …`: an **error** if the main sign-in domain is not registered (sign-in is broken), a **warning** for other domains (sign-in there is currently handed off to the main domain). Failures include the exact address to register. It never blocks startup or publishing, and does not run in development or task previews.
- Tests: `pnpm --filter @workspace/api-server test` (fake OIDC provider), `face-translate`: `test:seo`, `test:a11y`, `test:auth` (Playwright; set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the system chromium).

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

- Before you finish any task that changes files, run these two commands from the repository root, in this order:
  1. `pnpm exec trunk fmt`
  2. `pnpm exec trunk check --fix`
- If `trunk check` still reports an issue after `--fix`, correct the cause. Do not add an ignore entry or skip the check without approval from the user.
- Commit the changes that `trunk fmt` and `trunk check --fix` make together with the task.
- Do not format generated code by hand. Run `pnpm --filter @workspace/api-spec run codegen` to change `lib/api-zod/src/generated` or `lib/api-client-react/src/generated`. Trunk does not format these folders.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
