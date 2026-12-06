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

- For pixel/viewport browser checks, set `TEST_BASE_URL=http://localhost:80`.
  **Why:** Top-level visits to the development domain can receive an injected
  development banner above the app. This offsets the whole split screen and
  causes false short-keyboard viewport failures; the local shared proxy avoids
  that banner without changing the app or weakening its assertions.
  **How to apply:** Keep the existing system Chromium override, and use the
  localhost proxy for layout checks. Signed-cookie account checks may still
  use the HTTPS development domain.

## Browser speech-synthesis stubs

Stub the utterance constructor together with synthesis and voice enumeration.

**Why:** Native `SpeechSynthesisUtterance.voice` rejects plain-object voice
fixtures because they are not platform `SpeechSynthesisVoice` instances. A fake
voice list alone can make an otherwise correct playback test fail before speech
is queued.

**How to apply:** Keep the constructor and voices in the same test stub, and use
physical-device checks to establish real voice availability.
