# Expo Mobile App Specification

## 1. Overview and Goals

FlipTalk ("마주보기 번역") is a face-to-face translator for two people sharing one phone or tablet.
Its core product promise is simple: a speaker checks the back-translation in their own language, and only the exact translation they approve is passed to the partner's screen, speech output, or conversation history.

This specification defines a phased Expo native app (`artifacts/mobile`) grounded in [issue #19](https://github.com/AndrewDongminYoo/fliptalk/issues/19).
The first release validates where native adds the most immediate value — **reliable voice input and draft editing on a physical device** — before investing in mobile authentication, server history sync, or 20-language expansion.

### Phase 1 (Validation Baseline — Build First)

- No sign-in and no server-side conversation persistence; history lives only in the current screen state.
- One language pair only: Korean (`KO`) ↔ English (`EN-US`).
- Reuse the existing `POST /api/translate/check` endpoint with zero API server changes.
- Verify on a physical device that two people sitting across a phone can speak sentences containing negation and dates (for example, `"내일은 안 되고 모레는 돼요"`), read the back-translation, edit if needed, and reveal only approved messages to the partner.
- Advance to Phase 2 only after Phase 1 proves that speaking and editing feel measurably better than the web app.

### Phase 2 (Sync, Accounts, and Full Parity — After Phase 1 Gate)

- Mobile authentication (`Authorization: Bearer`, signed `X-Guest-Token`, PKCE Google sign-in), server-persisted conversations with verified-turn storage and idempotent retries, `History` / `HistoryDetail` / `Account` screens, Apple App Review 4.8 review, and multi-language expansion.

### Non-Goals

- Auto-sending partner replies in solo mode without the speaker's confirmation (explicitly omitted from v1 because it conflicts with the "send only what I confirmed" promise; future solo mode may read the back-translation aloud for confirmation instead).
- Building a custom multi-language in-app IME keyboard for iPhone.
- Supporting Expo Go; native speech recognition requires a Development Build from day one.
- Replacing the web app (`artifacts/face-translate`) or adding offline on-device translation.

---

## 2. Monorepo and Package Architecture

```log
artifacts/
  api-server/        Express 5 API (reused as-is in Phase 1; extended for mobile auth in Phase 2)
  face-translate/    Existing React + Vite web app
  mobile/            New Expo CNG / Development Build app (Expo Router)
lib/
  api-spec/          OpenAPI 3.1 spec + Orval config
  api-zod/           Generated Zod schemas
  api-client-react/  Generated TanStack Query v5 hooks + customFetch
  db/                Drizzle ORM schema (PostgreSQL)
  shared/            DOM-free shared TS package (extracted incrementally as needed)
```

### Expo SDK and Workspace Setup

- Select the target **Expo SDK** version first, then adopt the exact React and React Native versions prescribed by that SDK rather than pinning React `19.1.0` up front.
- Start from Expo's default Metro configuration (`expo/metro-config`), which includes built-in monorepo detection in recent SDKs, and add workspace-specific Metro overrides only if pnpm resolution actually fails.
- Use Expo CNG (`app.config.ts` + config plugins) and a Development Build (`expo prebuild` / local simulator and physical device builds).
- In Phase 1, `artifacts/mobile` calls `POST /api/translate/check` via `@workspace/api-client-react` (`setBaseUrl`) and reuses only the minimal Korean/English labels and types needed for the split conversation screen.
- Extract `lib/shared` (`i18n`, `language-pair`, `conversation-mode`) when Phase 2 expands to full multi-language parity.

---

## 3. Core Invariants: Checked Turn Atomicity and No Auto-Send

### 3.1 Immutable Checked Turn

In the current web app (`artifacts/face-translate/src/components/half-panel.tsx` and `src/pages/conversation.tsx`), the parent re-reads language codes from conversation state on send, and the server saves `translatedText` without checking that it matches the checked translation response.

In the mobile app, a translation check produces a single immutable turn object:

```ts
type CheckedTurn = {
  originalText: string;
  sourceLang: string;
  targetLang: string;
  translatedText: string;
  backTranslatedText: string;
};
```

Rules enforced from Phase 1:

- **Approve the exact checked turn**: tapping Send delivers the `CheckedTurn` snapshot directly; the parent never re-reads languages from ambient state to assemble a message.
- **Strict invalidation and in-flight response guard**: record a monotonic draft/language version (or request ID) when starting `/api/translate/check`.
  Any edit to `originalText` or any change to `sourceLang` / `targetLang` immediately invalidates both the current `CheckedTurn` and any in-flight check request; responses arriving for a stale version must be discarded rather than applied.
- **No leak before approval**: unapproved drafts and checked-but-unsent turns are never shown on the partner's half, never spoken via TTS, and never written to conversation history.
- **No auto-send**: automatic back-translation check after dictation stops is allowed, but sending always requires explicit speaker approval. Solo-mode auto-send is excluded from v1.

### 3.2 Phase 2 Server Persistence Rules (Not Porting Existing Web Defects)

When server-backed history is connected in Phase 2:

- **Check-to-save binding**: tie the saved message to the checked translation result (for example, via a short-lived server-signed check token or verified payload hash) so the server stores only a translation that came from `/api/translate/check`.
- **Idempotent message save**: attach a client-generated idempotency key per approved turn so retrying after a lost response never creates duplicate messages.
- **Error-aware conversation load**: do not port the web fallback in `artifacts/face-translate/src/pages/conversation.tsx` that creates a brand-new conversation on any `conv.isError` regardless of error kind. Only start a fresh conversation when the remembered conversation is definitively missing (`404`); surface retryable UI on network, `5xx`, or `401 session_expired` errors.

---

## 4. Native Voice Input, Playback, and Orientation (Issue #19)

### 4.1 Speech Recognition (STT) — Primary Native Value

Wrap `expo-speech-recognition` in `artifacts/mobile/src/lib/stt.ts`:

- Configure `lang` (`ko-KR` / `en-US` in Phase 1; expanded in Phase 2), `interimResults: true`, and `continuous: true`.
- Append live recognition results cleanly to the active draft, separating normal dictation stop from cancellation.
  On a normal `stop()`, wait for or accept the active session's final recognition result before triggering the automatic back-translation check (never auto-send) so trailing words or negations are not dropped.
  Discard late callbacks only for sessions invalidated by `abort()`, manual edit, send, clear, or microphone takeover.
- Enforce a single active microphone: starting dictation on one half stops the other half's recognizer and shows `micTakenOver`.
- Classify native errors into `blocked` (permission denied), `quiet` (user abort / no-speech), and `failed` (network, audio-capture, or unsupported locale).
- Request OS microphone and speech-recognition permissions from a bottom-oriented pre-prompt before the first voice turn so the system permission dialog faces the device owner.

### 4.2 Speech Synthesis (TTS) and Silent-Mode Caveat

Wrap `expo-speech` in `artifacts/mobile/src/lib/tts.ts`:

- Share one audio-session generation counter with STT so starting TTS cancels active dictation and starting dictation cancels active TTS.
- **Physical iPhone caveat**: Expo documents that `expo-speech` produces no audio when a physical iPhone's hardware Silent switch is enabled. Treat iOS silent-mode playback behavior and audio-session configuration as an explicit physical-device verification item rather than assuming playback works in Silent mode.
- For Phase 2 multi-language expansion, treat 20-language STT/TTS availability and Mandarin script matching (`ZH-HANS` vs `ZH-HANT`) as physical-device verification items rather than blanket guarantees.

### 4.3 Top-Half Orientation: Pickers, Dialogs, and Keyboard (Issue #19)

- **In-app rotated pickers and dialogs (iOS and Android)**: never use OS `<Picker>`, `Alert.alert`, or OS action sheets inside conversation controls. Render language pickers, menus, and confirmation dialogs as in-app overlays rotated `180deg` when opened from the top half (or `0deg` if the screen is currently inverted to `PORTRAIT_DOWN`).
- **Upright editing-sheet fallback for devices without `PORTRAIT_DOWN`**: iPhones without a Home button do not allow `UIInterfaceOrientationPortraitUpsideDown`, and some Android/tablet devices may also report `supportsOrientationLockAsync(PORTRAIT_DOWN) === false`.
  Whenever `PORTRAIT_DOWN` is unavailable at runtime, tapping edit on the top half opens an upright full-screen editing sheet with a clear turn-device cue so the top person can edit comfortably and approve their `CheckedTurn`.
- **Android and iPad `PORTRAIT_DOWN` (physical-device verification item)**: detect `PORTRAIT_DOWN` capability at runtime via `expo-screen-orientation` (`supportsOrientationLockAsync`).
  Where supported, lock `PORTRAIT_DOWN` and invert panel rotations (`top: 0deg`, `bottom: 180deg`) during top-half keyboard editing, always restoring `PORTRAIT_UP` on finish, blur, backgrounding (`AppState`), or unmount; otherwise fall back to the upright editing sheet above.
  Verify actual IME keyboard inversion on real Android and iPad hardware rather than treating it as guaranteed in advance.

---

## 5. Phase 1 Screen Scope and Real-Device Acceptance Gate

### Phase 1 Screen Scope

- Single split-screen `ConversationScreen` (`KO` ↔ `EN-US`), top half rotated `180deg`, bottom half upright.
- In-memory conversation list for the active session (approved turns only).
- Voice input (`expo-speech-recognition`) + keyboard editing (with iPhone turn-device upright sheet and Android/iPad `PORTRAIT_DOWN` test path) + in-app rotated dialogs/controls.
- Back-translation check via existing `POST /api/translate/check`, `CheckedTurn` atomic approval, and optional TTS replay (`expo-speech`).

### Phase 1 Real-Device Acceptance Gate

Before starting Phase 2, run a two-person physical-device test with one phone placed between the speakers:

1. Speak sentences with negation and dates in Korean and English (for example, `"내일은 안 되고 모레는 돼요"`).
2. Confirm interim dictation, automatic back-translation check on stop, and draft editing (which invalidates the previous check and requires a fresh check).
3. Confirm that unapproved drafts never appear on the partner's half, and that tapping Send delivers the exact checked translation.
4. Record whether speaking and editing are clearly more reliable and comfortable than the web app, along with physical-device findings for iPhone silent-mode TTS and Android/iPad `PORTRAIT_DOWN` behavior.

---

## 6. Phase 2: Mobile Auth, Server Sync, and App Store Compliance

Phase 2 begins only after the Phase 1 gate passes.

### 6.1 API Server Mobile Auth Contract

Keep existing web cookies (`__Host-ft_auth`, `ft_sid`) and their Origin/CSRF protections untouched.
Add parallel mobile header paths:

- **Account Bearer token (`Authorization: Bearer <token>`)**: checked in `accountSession` (`artifacts/api-server/src/middlewares/session.ts`) when `AUTH_COOKIE` is absent, reusing `findSession(token)` SHA-256 hash lookup. Invalid/expired Bearer tokens still return `401 session_expired` without falling back to guest data. Cookie-authenticated state-changing routes keep mandatory Origin/CSRF checks; Bearer-authenticated routes authenticate via the header token.
- **Signed guest token (`X-Guest-Token`)**: checked in `deviceSession` when `ft_sid` is absent, using the same `SESSION_SECRET` HMAC verification. Issued in the `X-Guest-Token` response header when a mobile guest creates data, and stored in `expo-secure-store`.
- **Guest history import (`/api/auth/import-guest-history`)**: update both the route validation (`artifacts/api-server/src/routes/auth.ts`) and the OpenAPI request schema (`ImportGuestHistoryBody` in `lib/api-spec/openapi.yaml`) so cookie-authenticated web requests continue to require `csrfToken` plus Origin checks and explicit confirmation, while Bearer-authenticated mobile requests omit `csrfToken` and supply explicit confirmation alongside the signed `X-Guest-Token` header.
- **Mobile Google OAuth (PKCE + one-time code exchange)**: launch `expo-auth-session` against `GET /api/auth/google/start` with an allowlisted redirect URI and PKCE `code_challenge`, then exchange the short-lived single-use code at `POST /api/auth/mobile/exchange` for a Bearer session token.
- **OpenAPI and threat model**: declare `bearerAuth`, `guestToken`, and `/api/auth/mobile/exchange` in `lib/api-spec/openapi.yaml`, regenerate `@workspace/api-client-react` and `@workspace/api-zod`, extend `customFetch` with `setGuestTokenGetter`, and update `threat_model.md`.

### 6.2 iOS App Store Review Guideline 4.8 (Equivalent Login)

If Google sign-in is shipped in the iOS app, Apple App Review Guideline 4.8 requires an equivalent privacy-preserving login option (Sign in with Apple) unless an exemption applies.
Before implementing Google sign-in on iOS, complete an explicit decision gate: either add Sign in with Apple alongside Google sign-in in `api-server` and `artifacts/mobile`, or confirm whether the iOS build ships guest-only until Apple Sign-In is ready.

### 6.3 Phase 2 Screens and Parity

- Extract `lib/shared` (`i18n`, `language-pair`, `conversation-mode`) and expand to all 20 languages in `lib/shared/src/languages.ts` with per-panel independent RTL (`direction: 'rtl' | 'ltr'` + `writingDirection`, never global `I18nManager.forceRTL()`).
- Port `History`, `HistoryDetail`, and `Account` screens, mirroring the web identity-lifecycle reset on sign-out, expiry, or account switch.
- Add 500-message rollover (`409 conversation_full`) and idempotent, check-bound message persistence.

---

## 7. Verification and Issue Breakdown

### Automated Checks

- `pnpm run typecheck`, `pnpm knip`, `pnpm fmt`, and `pnpm lint`.
- Phase 2 API tests (`pnpm --filter @workspace/api-server test`): Bearer auth, signed `X-Guest-Token`, `POST /api/auth/import-guest-history` (both web CSRF-protected cookie path and mobile Bearer + guest-token path), PKCE exchange, check-to-save binding, idempotent message save, and error-kind handling.

### Physical-Device Verification Items (Explicitly Not Assumed)

- Phase 1 two-person KO ↔ EN voice input, back-translation edit, and atomic send on a real phone.
- `expo-speech` behavior on a physical iPhone in Silent mode.
- `PORTRAIT_DOWN` OS keyboard inversion on real Android and iPad hardware.
- Phase 2 20-language STT/TTS locale availability on real iOS and Android devices.
