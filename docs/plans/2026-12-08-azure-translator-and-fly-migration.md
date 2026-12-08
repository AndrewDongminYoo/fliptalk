# Azure Translator swap and move off Replit

Approved on 2026-12-08.
Two changes ship separately.
Change A replaces DeepL with Azure AI Translator and ships on the current Replit deployment.
Change B moves hosting from Replit to Fly.io and Neon before the Replit paid period ends (end of December 2026).

## Why

- DeepL API Free forbids personal data (DeepL Pro terms §8.3.11) and lets DeepL store content without limit (§3.3.2).
  The paid DeepL API (Growth) has a fixed monthly fee.
- Azure AI Translator text translation does not store customer data and is not used for training.
  The F0 tier gives 2 million characters a month, does not expire, and blocks with `403001` instead of charging.
- The Replit paid plan ends after December 2026.
  On the free plan a published app goes down every 30 days and custom domain connections are removed.

## Change A: Azure AI Translator

Scope:

- Replace `artifacts/api-server/src/lib/deepl.ts` with an Azure Translator module.
  Do not add a provider abstraction.
  Remove the DeepL code and the `DEEPL_*` variables.
- Keep the app language list and codes (`LANGUAGES`, stored rows, web and mobile clients) as they are.
  Map them to Azure codes inside the module, for `from` and `to`:

  | App code         | Azure code |
  | ---------------- | ---------- |
  | `EN-US`, `EN-GB` | `en`       |
  | `ZH-HANS`        | `zh-Hans`  |
  | `ZH-HANT`        | `zh-Hant`  |
  | `PT-BR`          | `pt`       |
  | `PT-PT`          | `pt-pt`    |
  | All other codes  | lower case |

- Keep the behavior from #49 for the new configuration: `mock` is refused in production, and an invalid configuration fails at startup.
- Map `403001` (free quota used up) to its own error, not to a generic provider failure.
- Use the v3.0 text translation endpoint with NMT only.
  Do not use the LLM options, because they bring abuse-monitoring storage terms.
- Show a machine translation notice on every surface that shows translations: the conversation screen, the one-person thread, the history detail, and the mobile app.
  Microsoft Product Terms "Translation Attribution" require "reasonably prominent notice that the text has been automatically translated by the subject Service".
- Update the copy that names DeepL: homepage guide and JSON-LD, privacy policy, terms, `README.md`, `replit.md`, `threat_model.md`, `docs/uptime-monitoring.md`, `seo_strategy.md`.
  The privacy policy states the overseas transfer: recipient, country, data items, purpose and retention.
- Change `lib/api-spec/openapi.yaml` and regenerate `lib/api-zod` and `lib/api-client-react`.
  Do not edit the generated files.

Steps:

```plaintext
1. Translator module, code mapping, config checks, route error mapping
   → verify: pnpm --filter @workspace/api-server test (mock tier), typecheck
2. OpenAPI text and regenerated clients
   → verify: pnpm run typecheck
3. Machine translation notice on web and mobile
   → verify: face-translate browser tests, mobile tests, screenshot check
4. Copy changes (homepage, legal pages, docs)
   → verify: test:seo, trunk check
5. Owner sets AZURE_TRANSLATOR_KEY on Replit, then publish
   → verify: live bundle name, /sitemap.xml, /terms robots tag, one real translation
```

## Change B: Fly.io and Neon

Target: one Fly.io app in region `sin` that serves web and `/api` from one process, and Neon Free in Singapore.

Scope:

- Keep `createAppServer()` in `artifacts/face-translate/server.mjs` as the entry point and hand `/api` requests to the Express app in the same process.
  The SEO and compression tests build that server directly.
- Replace the `REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN` and `REPLIT_DEPLOYMENT` reads with explicit settings (`AUTH_PUBLIC_ORIGIN`, an allowed-origins list).
  Check the mobile app's API base URL and CORS origins.
- Set `trust proxy` for the Fly proxy.
- Decide the uptime monitor before cutover.
  `/api/healthz` runs `SELECT 1` every 180 seconds, which keeps Neon compute awake and can use up the Neon Free compute allowance.
  Point the monitor and the Fly health check at a liveness path that does not touch the database, or lengthen the interval past Neon's autosuspend.
- Update the privacy policy hosting line (Replit to Fly.io and Neon).

Steps:

```plaintext
1. Owner takes a safety backup now from the Replit Shell (pg_dump -Fc)
   → verify: pg_restore --list shows the tables
2. One-process server, environment settings, trust proxy
   → verify: api-server tests, test:seo, test:compression
3. Dockerfile and fly.toml; owner creates Fly and Neon accounts
   → verify: one translation and one Google sign-in on the fly.dev address
4. Cutover in a short maintenance window: stop writes, fresh pg_dump, CREATE EXTENSION pg_trgm on Neon, pg_restore --no-owner --no-privileges, switch DNS, update Google OAuth if needed
   → verify: custom domain serves the new bundle, history shows old conversations, uptime monitor is green
```

Finish the cutover before the Replit paid period ends, because the downgrade removes the custom domain connection.

## Correction (2026-12-08, later the same day)

The owner decided not to deploy Change A on Replit and to delete the Replit project once the move is done.
The Replit deployment stays up until DNS points at Fly.io, because `https://flip-talk.donminzzi.kr` was submitted to a DevFest Incheon lucky draw.
The production database holds only the owner's test data, so Change B drops the data migration.

Changed steps for Change B:

```plaintext
1. No backup or restore: create a new Neon project, CREATE EXTENSION pg_trgm, then push the schema (pnpm --filter @workspace/db run push)
   → verify: the tables exist in Neon
2. One-process server (artifacts/face-translate/start.mjs + artifacts/api-server/src/embedded.ts), PUBLIC_DOMAINS with REPLIT_DOMAINS as a fallback, /api/livez for liveness
   → verify: api-server tests, test:seo, test:compression, the build output served without node_modules
3. Dockerfile, .dockerignore and fly.toml; the owner creates the Fly app, sets its secrets, and deploys once with `fly deploy --env PUBLIC_DOMAINS=flip-talk.donminzzi.kr` so fliptalk.fly.dev is not redirected to the custom domain that still points at Replit
   → verify: one translation on https://fliptalk.fly.dev (Google sign-in always returns to AUTH_PUBLIC_ORIGIN, so it is verified after step 4)
4. Switch DNS for flip-talk.donminzzi.kr to Fly.io, add the certificate, point the uptime monitor at /api/livez, then delete the Replit project
   → verify: the custom domain serves the Fly build, one Google sign-in works, the uptime monitor is green; then deploy again with fly.toml as written so fliptalk.fly.dev redirects to the custom domain
```

Changes A and B ship together in the first Fly.io deployment.
