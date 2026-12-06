import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { createAudioSessionController } from './audio-session';

let nativeAbortHandler: (() => void) | null = null;

export function setNativeSttAbortHandler(handler: () => void): void {
  nativeAbortHandler = handler;
}

export const audioSession = createAudioSessionController({
  stopNativeStt: () => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // Recognizer may already be inactive.
    }
  },
  abortNativeStt: () => {
    if (nativeAbortHandler) {
      nativeAbortHandler();
      return;
    }
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // Recognizer may already be inactive.
    }
  },
  stopNativeTts: () => {
    void Speech.stop().catch(() => {
      // Ignore stop errors when no utterance is active.
    });
  },
});

export function stopAllAudio(): void {
  audioSession.cancelStt('abort');
  audioSession.stopTts();
}
