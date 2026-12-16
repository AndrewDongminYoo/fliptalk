# 마주보기 번역 (FlipTalk)

A face-to-face translator for two people who share one phone or tablet.
The screen is split in two, and the top half is rotated 180° so that each person reads their own side.
Each side speaks or types a draft, checks a back-translation in their own language, and sends it when the meaning is right.
Only approved messages pass to the other side and into the conversation history.

## Features

- Speech input through the browser Web Speech API, with Azure AI Translator translation and back-translation when speech stops or Check is pressed.
- A conversation history for each guest browser, with no sign-in required.
- Optional Google sign-in to keep history across devices, with sign-out of other devices and account deletion.

## Repository layout

```log
artifacts/
  api-server/      Express 5 API: translation proxy, conversations, Google sign-in
  face-translate/  React + Vite web app
  mobile/          Expo native mobile app
lib/
  api-spec/        OpenAPI spec and Orval config
  api-zod/         Generated Zod schemas
  api-client-react/ Generated React Query hooks
  db/              Drizzle ORM schema (PostgreSQL)
scripts/           Workspace scripts
```

## Requirements

- Node.js 24 (see `.node-version`)
- pnpm
- PostgreSQL
- An Azure AI Translator key (the F0 free tier is enough for a prototype)

## Configuration

The API server reads these environment variables:

| Variable                       | Required | Purpose                                                                                            |
| ------------------------------ | -------- | -------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                 | Yes      | PostgreSQL connection string                                                                       |
| `AZURE_TRANSLATOR_KEY`         | Yes*     | Azure AI Translator resource key (not required when `TRANSLATOR_MODE=mock`)                        |
| `AZURE_TRANSLATOR_REGION`      | No       | Resource region; required only for a regional or multi-service resource, not for a Global resource |
| `AZURE_TRANSLATOR_ENDPOINT`    | No       | Text translation endpoint; defaults to `https://api.cognitive.microsofttranslator.com`             |
| `TRANSLATOR_MODE`              | No       | `azure` (default when a key is set) or `mock` (non-production only; no network calls)              |
| `SESSION_SECRET`               | Yes      | Signs the guest session cookie (at least 16 characters)                                            |
| `GOOGLE_CLIENT_ID`             | No       | Enables Google sign-in                                                                             |
| `GOOGLE_CLIENT_SECRET`         | No       | Enables Google sign-in                                                                             |
| `AUTH_PUBLIC_ORIGIN`           | No       | Canonical origin for the Google redirect URI                                                       |
| `ALLOWED_ORIGINS`              | No       | Extra origins allowed by CORS                                                                      |
| `TRANSLATE_DAILY_CHAR_CAP`     | No       | Global daily translation character cap (default 200,000)                                           |
| `AUTH_LOGIN_STARTS_PER_10_MIN` | No       | Google sign-in starts allowed per IP in 10 minutes (default 30)                                    |

The API server also requires `PORT`.
The Vite config of the web app requires `PORT` and `BASE_PATH`.
Its dev server sends `/api` requests to `API_PROXY_TARGET` (default `http://localhost:8080`); the production build does not use this variable.

Google sign-in setup is described in [`docs/google-sign-in.md`](docs/google-sign-in.md).
Identity, ownership and other design decisions are in [`docs/architecture.md`](docs/architecture.md).

## Development

Set the required variables in each terminal that runs the schema push or the API server.
`DATABASE_URL` must name a local development database that already exists, and `SESSION_SECRET` must have at least 16 characters.

```plaintext
export DATABASE_URL="postgresql://$USER@localhost/fliptalk_dev"
export SESSION_SECRET=local-development-secret
```

Install the dependencies and prepare the database.
A new database needs the `pg_trgm` extension before the schema push.

```plaintext
pnpm install
psql "$DATABASE_URL" -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm'
pnpm --filter @workspace/db run push
```

Run the two servers in separate terminals.
Start the API server in the first one; `TRANSLATOR_MODE=mock` translates without an Azure key or network calls, so omit it to use `AZURE_TRANSLATOR_KEY`.

```plaintext
PORT=8080 TRANSLATOR_MODE=mock pnpm --filter @workspace/api-server run dev
```

Start the web app in the second one, then open `http://localhost:5173`.

```plaintext
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/face-translate run dev
```

If the API server uses another port, set `API_PROXY_TARGET` (for example `http://localhost:9000`) on the web app command.

Other commands:

```plaintext
pnpm run typecheck                                # Type-check every package
PORT=5173 BASE_PATH=/ pnpm run build              # Type-check and build every package
pnpm --filter @workspace/api-spec run codegen     # Regenerate the API client and Zod schemas
pnpm --filter @workspace/api-server test          # API tests with a fake OIDC provider
pnpm --filter @workspace/face-translate test:dev-proxy # Dev server /api proxy tests
pnpm --filter @workspace/face-translate test:seo  # SEO tests
pnpm --filter @workspace/face-translate test:a11y # Accessibility tests
pnpm --filter @workspace/face-translate test:translation-check # Check-before-send flow (Playwright)
pnpm --filter @workspace/face-translate test:auth # Sign-in flow tests (Playwright)
pnpm --filter @workspace/face-translate test:first-screen # First visit (Playwright)
pnpm --filter @workspace/face-translate test:one-person # One-person mode (Playwright)
pnpm --filter @workspace/face-translate test:history-search # History search (Playwright, writes to DATABASE_URL)
pnpm --filter @workspace/face-translate test:history-scroll # History scroll position (Playwright, writes to DATABASE_URL)
pnpm knip                                         # Find unused files, exports and dependencies
pnpm fmt                                          # Format with Trunk
pnpm lint                                         # Lint and scan with Trunk
```

The Playwright tests need both servers and `TEST_BASE_URL=http://localhost:5173`.
Install their browser once with `pnpm --filter @workspace/face-translate exec playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an installed Chrome.

Before committing, run `pnpm exec trunk fmt` and then `pnpm exec trunk check`; fix what they report instead of adding an ignore entry.
Never edit `lib/api-zod/src/generated` or `lib/api-client-react/src/generated` by hand: change `lib/api-spec/openapi.yaml` and run the codegen command.
Run the root `pnpm run typecheck` rather than one package's, because it rebuilds the shared library types first.

GitHub Actions runs `.github/workflows/ci.yml` on every pull request and every push to `main`.
One job runs the type check, knip, the schema push to an empty PostgreSQL database, the API and mobile tests, the production builds, and the `test:seo`, `test:dev-proxy` and `test:compression` web tests.
The other job starts both servers and runs the browser tests in Chromium.
CI does not run Trunk, so run that locally.

## Deployment

Production runs on Fly.io (`fly.toml`, `Dockerfile`) as one process: `artifacts/face-translate/start.mjs` serves the web documents and hands every `/api` request to the API's Express app.
The database is PostgreSQL on Neon with the `pg_trgm` extension.

```plaintext
fly secrets set DATABASE_URL=... SESSION_SECRET=... AZURE_TRANSLATOR_KEY=... GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... APPLE_CLIENT_IDS=... ALLOWED_MOBILE_REDIRECT_URIS=...
fly deploy
```

A missing optional secret does not stop the server; it turns the matching feature off (Google or Apple sign-in, mobile sign-in redirects).

Non-secret settings (`AUTH_PUBLIC_ORIGIN`, `PUBLIC_DOMAINS`, `AZURE_TRANSLATOR_REGION`) are in `fly.toml`.
Health checks and uptime monitors use `/api/livez`, which does not query the database; `/api/healthz` checks the database.
A new database needs `CREATE EXTENSION pg_trgm` and `pnpm --filter @workspace/db run push` before the first deploy.
`/api/healthz` runs only `SELECT 1`, so after a deploy also request `/api/auth/session` with any `__Host-ft_auth` cookie: it returns 200 only when the tables exist.

## Security

The threat model and the current controls are in [`threat_model.md`](threat_model.md).

## License

[MIT](LICENSE)
