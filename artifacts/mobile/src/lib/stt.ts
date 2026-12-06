import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { audioSession, setNativeSttAbortHandler } from './audio-runtime';
import {
  createNativeSttAdapter,
  type SttCancelReason,
  type SttErrorCategory,
} from './audio-session';
import type { Phase1LangCode } from './checked-turn';
import type { Side } from './orientation-policy';

export type SpeechPermissionStatus = Readonly<{
  granted: boolean;
  canAskAgain: boolean;
}>;

const nativeAdapter = createNativeSttAdapter(
  {
    start: (options) => ExpoSpeechRecognitionModule.start(options),
    stop: () => ExpoSpeechRecognitionModule.stop(),
    abort: () => {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Recognizer may already be inactive.
      }
    },
    onResult: (listener) => {
      ExpoSpeechRecognitionModule.addListener('result', (event) => {
        listener({
          transcript: event.results[0]?.transcript ?? '',
          isFinal: event.isFinal,
        });
      });
    },
    onEnd: (listener) => {
      ExpoSpeechRecognitionModule.addListener('end', () => listener());
    },
    onError: (listener) => {
      ExpoSpeechRecognitionModule.addListener('error', (event) =>
        listener(event.error),
      );
    },
  },
  audioSession,
);

setNativeSttAbortHandler(() => {
  nativeAdapter.abortNativeIfRunning();
});

export async function getSpeechPermissionStatus(): Promise<SpeechPermissionStatus> {
  try {
    const res = await ExpoSpeechRecognitionModule.getPermissionsAsync();
    return { granted: res.granted, canAskAgain: res.canAskAgain };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function requestSpeechPermission(): Promise<SpeechPermissionStatus> {
  try {
    const res = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    return { granted: res.granted, canAskAgain: res.canAskAgain };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export function startDictation(options: {
  side: Side;
  lang: Phase1LangCode;
  baseDraft: string;
  onDraft: (text: string) => void;
  onFinalComplete: (text: string) => void;
  onTakenOver: () => void;
  onError: (category: SttErrorCategory) => void;
  onEnded: () => void;
}): number | null {
  return nativeAdapter.startDictation(options);
}

export function stopDictation(sessionId: number): void {
  nativeAdapter.stopDictation(sessionId);
}

export function cancelDictation(reason: SttCancelReason): void {
  nativeAdapter.cancelDictation(reason);
}
