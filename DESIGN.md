# FlipTalk Design Guide (Web to Mobile Standard)

This document defines the visual, interaction, and localization standards shared between the FlipTalk web app (`artifacts/face-translate`) and the native mobile app (`artifacts/mobile`).
Apply these rules whenever porting web surfaces to native mobile or adding new screens.

## 1. Visual Identity and Color Tokens

Keep the overall interface clean and minimalist while preserving FlipTalk's dual-speaker identity so two people sharing one device can tell their halves apart at a glance.

| Role                     | Top Speaker (Cobalt) | Bottom Speaker (Coral) | Neutral / Shared                                           |
| ------------------------ | -------------------- | ---------------------- | ---------------------------------------------------------- |
| Panel surface            | `#f4f7ff`            | `#ffffff`              | `#f8fafc` (secondary screens)                              |
| Language chip background | `#e4ecff`            | `#fff0eb`              | `#e2e8f0` (neutral chip)                                   |
| Language chip text       | `#1e3a8a`            | `#9a3412`              | `#0f172a` (primary ink)                                    |
| Primary Speak CTA        | `#2b50c6`            | `#d94e32`              | `#dc2626` (active listening / destructive)                 |
| Incoming bubble border   | `#d7e3ff`            | `#fce1d8`              | `#e2e8f0` (card border)                                    |
| Check-confirmed Send CTA | `#15803d`            | `#15803d`              | `#f0fdf4` (back-translation check surface)                 |
| Center divider bar       | —                    | —                      | `#0f172a` bar, `#1e293b` buttons, `#1d4ed8` signed-in pill |

## 2. Voice-First Hierarchy and Copy Nuance

FlipTalk is designed for face-to-face spoken conversation first, with typing as a fallback when speaking is impractical.

- Give the **Speak** button the strongest visual weight in the panel: brand accent fill, white microphone icon, and bold label.
- Give the keyboard entry button a muted secondary surface (`#f8fafc` fill, `#e2e8f0` border, `#64748b` text) so it reads clearly as an alternative rather than the primary action.
- Across all 20 locales in `@workspace/shared`, keep the `keyboard` label phrased as an alternative to speaking (e.g., `Type instead`, `직접 입력`, `文字で入力`, `改用打字`).
- Use a dedicated keyboard-only placeholder inside text inputs (`Type what you want to say`, `전할 말을 직접 입력해 주세요`) instead of reusing a combined "type or speak" placeholder while in typing mode.

## 3. Touch Targets, Dynamic Type, and Avatars

- Never disable system font scaling (`allowFontScaling` remains `true`).
- Apply natural CJK line breaking (`lineBreakStrategyIOS="hangul-word"` for Korean, `lineBreakStrategyIOS="standard"` for Japanese/Chinese, and `textBreakStrategy="highQuality"` on Android via `cjkTextProps`) on all multi-line messages, prompts, and descriptions so Korean text wraps by word boundary rather than splitting syllables.
- Meet mobile touch-target minimums on interactive controls:
  - Primary conversation actions (`Speak`, `Type instead`, `Check`, `Send`): `minHeight: 48` with `15–16pt` text.
  - Auth provider buttons (Google and Apple): `minHeight: 52` with matching corner radii (`12pt`) and official brand artwork (`assets/google-g.png` on `#ffffff` with `#747775` border for Google; native `AppleAuthenticationButton` for Apple).
  - Divider and header navigation pills: `minHeight: 40` inside a `minHeight: 54` divider bar.
  - Secondary inline actions (`Play again`, `Delete`, `Revoke`, `Sign out all devices`): `minHeight: 36–38` with comfortable horizontal padding.
- Render account avatars at `26×26` (`borderRadius: 13`) in the divider bar and `44×44` in the Account profile card whenever `user.picture` is present.
- Pair divider navigation actions (`History`, `New chat`) with crisp icons so they scan faster than text-only pills.

## 4. Per-Panel Direction (LTR and RTL)

- Never call global `I18nManager.forceRTL()`; apply `direction: 'rtl' | 'ltr'`, `writingDirection`, and `textAlign` independently per speaker panel using `languageDirection(lang)` from `@workspace/shared`.
- Place the primary **Speak** button on the trailing edge (right in LTR, left in RTL) while idle, and promote **Check** / **Send** to the trailing edge once a draft is ready so the next primary step stays under the speaker's dominant thumb.
- Highlight the active listening panel with a subtle speaker-accent gradient glow and accent border while dictation is running.
- In inline keyboard editing mode, align the action row (`Close`, `Clear`, `Check` / `Send`) to `justifyContent: 'flex-end'` so edit controls stay on the same side as the **Speak** button in both LTR and RTL.
- In conversation history lists and detail headers, display the conversation starter's language on the left (`bottom ↔ top` by default, or `top ↔ bottom` when the first recorded message came from the top speaker).

## 5. Keyboard Transitions and SafeArea Surfaces

- Match the root container background behind the bottom half to the bottom panel surface (`#ffffff`) and fill the top SafeArea inset with the top panel surface (`#f4f7ff`).
- Never leave a dark `#0f172a` root background visible beneath or beside the software keyboard when insets shift.
- On iOS, drive bottom keyboard padding from `Keyboard.addListener('keyboardWillShow' / 'keyboardWillHide')` using the event's `duration` and cubic ease-out curve so panel resizing stays synchronized with the native keyboard animation.
- Stop active dictation and TTS immediately whenever the conversation screen blurs (`useFocusEffect` cleanup) or navigates to another screen.

## 6. Clarity for Account and Session Controls

- Place **Sign out all devices** (`모든 기기 로그아웃`) inside the **Signed-in devices** (`로그인된 기기`) section next to its heading, paired with an inline note explaining that it also signs out the current device.
- Use unambiguous consent labels for guest import (e.g., `이 계정으로 가져오기` instead of phrasing that can be misread as exporting out of the account).

## 7. First-Launch Onboarding

- On first installation only (persisted via `maju.onboardingSeen` in `AsyncStorage`), present a concise 3-step upright modal introducing:
  1. Face-to-face split screen with the top half rotated 180 degrees.
  2. Voice-first speaking with keyboard input as a quiet-place fallback.
  3. Back-translation verification before tapping **Send**.
