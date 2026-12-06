# One-person read-aloud experiment

The shared split screen remains the default. The conversation menu switches to
an owner-facing view; that choice is stored on this device, not on the account.
The owner remains the bottom speaker and the partner remains the top speaker,
so both modes use the same saved conversation, transcript and history.

The owner checks the back-translation before sending. A saved owner message
automatically plays in its saved target language. Partner replies use the
existing translation-check request too, but do not show or require its
back-translation: the forward translation is saved immediately. This deliberately
keeps the API and saved-message contract unchanged.

Playback uses only browser speech synthesis. A missing voice, unsupported speech
synthesis or playback error leaves the large translation visible and displays a
notice in the owner's UI language. Voices that arrive late are awaited briefly.
Opening either microphone cancels current and pending playback. Manual playback
also ends dictation, without checking or sending its partial text.

## Analytics

No message text is sent in these events.

| Event                            | Properties                                                        |
| -------------------------------- | ----------------------------------------------------------------- |
| `conversation_mode_changed`      | `from`, `to`                                                      |
| `translation_playback_requested` | `mode`, `automatic`, `language`                                   |
| `translation_playback_started`   | `mode`, `automatic`, `language`                                   |
| `translation_playback_failed`    | same properties plus `reason`: `unsupported`, `no_voice`, `error` |
| `partner_turn_started`           | `language`                                                        |
| `partner_turn_saved`             | `input`, `language`                                               |

The existing split-screen `translation_played` event is preserved.

## Checks and remaining real-device unknowns

`pnpm --filter @workspace/face-translate run test:one-person` uses Playwright
with recognition, synthesis and API responses stubbed. It does not establish
that a particular physical phone has the required voice or speech recognizer.

Real iOS and Android testing is deliberately outside this change. A later
manual check must record:

- iOS Safari's automatic playback policy after the asynchronous save, including
  whether tapping replay is required.
- iOS silent-switch, volume, Bluetooth/headphone and interruption behavior.
- Android Chrome voice availability and permission/recognition behavior.
- Voice downloads and late voice loading for each intended language, including
  Simplified and Traditional Chinese, and behavior while offline.
- Whether the microphone can pick up the tail of speaker audio after cancellation
  in a noisy taxi or shop; recognition and synthesis are stubbed in automation.
