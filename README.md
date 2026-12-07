# 마주보기 번역 (FlipTalk)

A face-to-face translator for two people who share one phone or tablet.
The screen is split in two, and the top half is rotated 180° so that each person reads their own side.
Each side speaks or types a draft, checks a DeepL back-translation in their own language, and sends it when the meaning is right.
Only approved messages pass to the other side and into the conversation history.

## Features

- Speech input through the browser Web Speech API, with DeepL translation and back-translation when speech stops or Check is pressed.
- A conversation history for each guest browser, with no sign-in required.
- Optional Google sign-in to keep history across devices, with sign-out of other devices and account deletion.

## Repository layout

```log
artifacts/
  api-server/      Express 5 API: translation proxy, conversations, Google sign-in
  face-translate/  React + Vite web app
  mobile/          Expo native mobile app
  mockup-sandbox/  Design canvas for UI mockups (development only)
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
- A DeepL API key

## Configuration

The API server reads these environment variables:

| Variable                       | Required | Purpose                                                                                                                       |
| ------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                 | Yes      | PostgreSQL connection string                                                                                                  |
| `DEEPL_API_KEY`                | Yes*     | DeepL key; `:fx` keys use `api-free.deepl.com` (not required when `DEEPL_TIER=mock`)                                          |
| `DEEPL_TIER`                   | No       | Explicit DeepL tier: `mock` (non-prod only), `free` (requires `:fx` key), or `pro` (rejects `:fx` key)                        |
| `DEEPL_ALLOW_FREE_IN_PROD`     | No       | Set `true` only as a temporary opt-in if deploying a `:fx` Free key under `NODE_ENV=production` before switching to a Pro key |
| `SESSION_SECRET`               | Yes      | Signs the guest session cookie (at least 16 characters)                                                                       |
| `GOOGLE_CLIENT_ID`             | No       | Enables Google sign-in                                                                                                        |
| `GOOGLE_CLIENT_SECRET`         | No       | Enables Google sign-in                                                                                                        |
| `AUTH_PUBLIC_ORIGIN`           | No       | Canonical origin for the Google redirect URI                                                                                  |
| `ALLOWED_ORIGINS`              | No       | Extra origins allowed by CORS                                                                                                 |
| `TRANSLATE_DAILY_CHAR_CAP`     | No       | Global daily translation character cap (default 200,000)                                                                      |
| `AUTH_LOGIN_STARTS_PER_10_MIN` | No       | Google sign-in starts allowed per IP in 10 minutes (default 30)                                                               |

The Vite configs of the web app and the mockup sandbox require `PORT` and `BASE_PATH`.

Google sign-in setup is described in [`replit.md`](replit.md#google-sign-in-setup).

## Development

```plaintext
pnpm install
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/face-translate run dev
```

Other commands:

```plaintext
pnpm run typecheck                                # Type-check every package
PORT=5173 BASE_PATH=/ pnpm run build              # Type-check and build every package
pnpm --filter @workspace/api-spec run codegen     # Regenerate the API client and Zod schemas
pnpm --filter @workspace/api-server test          # API tests with a fake OIDC provider
pnpm --filter @workspace/face-translate test:seo  # SEO tests
pnpm --filter @workspace/face-translate test:a11y # Accessibility tests
pnpm --filter @workspace/face-translate test:translation-check # Check-before-send flow (Playwright)
pnpm --filter @workspace/face-translate test:auth # Sign-in flow tests (Playwright)
pnpm knip                                         # Find unused files, exports and dependencies
pnpm fmt                                          # Format with Trunk
pnpm lint                                         # Lint and scan with Trunk
```

## Security

The threat model and the current controls are in [`threat_model.md`](threat_model.md).

## License

[MIT](LICENSE)
