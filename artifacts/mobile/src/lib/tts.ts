import * as Speech from 'expo-speech';
import { audioSession } from './audio-runtime';
import { selectVoiceIdentifier, speechLocaleFor } from './audio-session';
import type { Phase1LangCode } from './checked-turn';

export async function speakTranslation(options: {
  text: string;
  lang: Phase1LangCode;
  onDone?: () => void;
  onError?: () => void;
}): Promise<void> {
  const trimmed = options.text.trim();
  if (!trimmed) return;

  const locale = speechLocaleFor(options.lang);
  const ttsId = audioSession.beginTts({
    onDone: () => options.onDone?.(),
    onError: () => options.onError?.(),
  });

  let voice: string | undefined;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    voice = selectVoiceIdentifier(voices, locale);
  } catch {
    voice = undefined;
  }

  // Abort if STT or a newer TTS started while resolving available voices.
  if (!audioSession.isCurrentTts(ttsId)) return;

  try {
    Speech.speak(trimmed, {
      language: locale,
      voice,
      onDone: () => audioSession.handleTtsDone(ttsId),
      onStopped: () => audioSession.handleTtsDone(ttsId),
      onError: () => audioSession.handleTtsError(ttsId),
    });
  } catch {
    audioSession.handleTtsError(ttsId);
  }
}
