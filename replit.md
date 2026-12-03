# 마주보기 번역 (Face-to-face translator)

Two people share one device lying between them; the screen is split top (rotated 180°) / bottom, drafts are translated live via DeepL, and only speaker-approved messages pass to the other side and into the chronological history.

- Requires secret `DEEPL_API_KEY` (free keys ending in `:fx` automatically use api-free.deepl.com).
- Speech input uses the browser Web Speech API (client-side); translation is proxied through the API server so the key never reaches the browser.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

- No user accounts: each browser gets an anonymous device session (signed httpOnly `ft_sid` cookie, needs `SESSION_SECRET`). All conversation queries are scoped to that owner id; legacy rows with NULL `owner_id` are unreachable.
- CORS is restricted to the project's own domains (`REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN`, optional `ALLOWED_ORIGINS`).
- `/api/translate` is rate limited in memory per session, per IP, and by a global daily character cap (`TRANSLATE_DAILY_CHAR_CAP`, default 200k). `/api/translation/status` never exposes DeepL usage numbers.

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
