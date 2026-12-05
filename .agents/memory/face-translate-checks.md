---
name: face-translate check prerequisites
description: What must be running/built before face-translate typecheck and tests give meaningful results.
---

- Per-artifact `typecheck` can report bogus errors (missing api-client exports) from stale lib declarations; run the root `pnpm run typecheck`, which rebuilds libs first.
- `test:seo` reads the production build: run `PORT=5173 BASE_PATH=/ pnpm run build` first.
- `test:compression` rebuilds dist itself (overwrites dist/public), so it also refreshes what `test:seo` reads.
- `test:history-*` need the API server workflow running (502 on /api otherwise → 30s timeouts).
  **Why:** these false failures look like regressions but are environment state.
  **How to apply:** before judging a face-translate test failure, check these three first.
