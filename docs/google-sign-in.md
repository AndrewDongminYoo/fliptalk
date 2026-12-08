# Google sign-in setup

## OAuth client

1. Google Cloud Console → APIs & Services → OAuth consent screen: External, app name "마주보기 번역", scopes `openid`, `email` and `profile` only.
   Adding any other scope requires Google review.
2. Credentials → OAuth client ID (Web application).
   Authorized redirect URI: `https://flip-talk.donminzzi.kr/api/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as Fly secrets.
4. `AUTH_PUBLIC_ORIGIN` (in `fly.toml`: `https://flip-talk.donminzzi.kr`) fixes the origin of the redirect URI.
   Without it, production uses the first `PUBLIC_DOMAINS` entry; outside production there is no public origin, so Google sign-in is off.
   A sign-in started on another host returns to this origin.

Without the secrets, `/account` shows "아직 준비 중" and `/api/auth/google/start` redirects back with `auth_error=unconfigured`; translation is unaffected.

## Consent screen

- Branding URLs: home page `https://flip-talk.donminzzi.kr/`, privacy policy `https://flip-talk.donminzzi.kr/privacy`, terms of service `https://flip-talk.donminzzi.kr/terms`.
- The legal pages are static files (`artifacts/face-translate/public/privacy.html`, `public/terms.html`) served at their clean URLs by `server.mjs`, and by a development middleware in `vite.config.ts`.
  Keep them accurate when data collection or features change.
- The consent screen is in production (audience External) since 2026-12-05.
- The terms of service are a draft (GitHub #5): review the text, remove the draft notice and the `noindex`, add `/terms` back to the sitemap, and enter the terms URL under Branding.

## Checks

- The api-server tests pin the `redirect_uri` that `/api/auth/google/start` sends for each domain configuration.
- `pnpm --filter @workspace/api-server run check:google-redirect -- https://flip-talk.donminzzi.kr` asks Google whether an address is registered (needs `GOOGLE_CLIENT_ID`).
  Run it after changing domains; it fails with the exact address to add.
- In production (`NODE_ENV=production`) the API server runs the same check at startup and then daily for `AUTH_PUBLIC_ORIGIN` and every `PUBLIC_DOMAINS` entry.
  The logs show `Google sign-in redirect check: …`: an error if the main sign-in domain is not registered, a warning for other domains.
  It never blocks startup.
- Guest history saved under the old `flip-talk-translator.replit.app` cookie is not reachable on the custom domain (accepted on 2026-12-05).
