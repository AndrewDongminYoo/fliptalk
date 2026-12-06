import { findLanguageInfo } from '@workspace/shared';
import type { LangCode } from './checked-turn';
import type { Side } from './orientation-policy';

export type SttErrorCategory = 'blocked' | 'quiet' | 'failed';

export type SttCancelReason =
  'abort' | 'manual_edit' | 'send' | 'clear' | 'takeover' | 'tts';

export type SttSessionCallbacks = Readonly<{
  side: Side;
  baseDraft: string;
  onDraft: (text: string) => void;
  onFinalComplete: (text: string) => void;
  onTakenOver: () => void;
  onError: (category: SttErrorCategory) => void;
  onEnded: () => void;
}>;

export type TtsSessionCallbacks = Readonly<{
  onDone: () => void;
  onError: () => void;
}>;

export type NativeAudioBridge = Readonly<{
  stopNativeStt: () => void;
  abortNativeStt: () => void;
  stopNativeTts: () => void;
}>;

export type VoiceCandidate = Readonly<{
  identifier: string;
  language: string;
}>;

type ActiveStt = {
  id: number;
  side: Side;
  committedText: string;
  latestText: string;
  phase: 'listening' | 'stopping';
  callbacks: SttSessionCallbacks;
};

type ActiveTts = {
  id: number;
  callbacks: TtsSessionCallbacks;
};

const BLOCKED_ERRORS = new Set(['not-allowed', 'service-not-allowed']);
const QUIET_ERRORS = new Set(['aborted', 'no-speech', 'speech-timeout']);

export function speechLocaleFor(code: LangCode): string {
  return findLanguageInfo(code).speechLocale;
}

export function classifySttError(code: string): SttErrorCategory {
  if (BLOCKED_ERRORS.has(code)) return 'blocked';
  if (QUIET_ERRORS.has(code)) return 'quiet';
  return 'failed';
}

export function selectVoiceIdentifier(
  voices: readonly VoiceCandidate[],
  locale: string,
): string | undefined {
  const normalized = locale.toLowerCase();
  const exact = voices.find((v) => v.language.toLowerCase() === normalized);
  if (exact) return exact.identifier;

  const prefix = normalized.split('-')[0];
  const fallback = voices.find(
    (v) => v.language.toLowerCase().split('-')[0] === prefix,
  );
  return fallback?.identifier;
}

function combineDraft(committed: string, transcript: string): string {
  const trimmedCommitted = committed.trim();
  const trimmedTranscript = transcript.trim();
  if (!trimmedCommitted) return trimmedTranscript;
  if (!trimmedTranscript) return trimmedCommitted;
  return `${trimmedCommitted} ${trimmedTranscript}`;
}

export type AudioSessionController = ReturnType<
  typeof createAudioSessionController
>;

export function createAudioSessionController(bridge: NativeAudioBridge) {
  let generation = 0;
  let activeStt: ActiveStt | null = null;
  let activeTts: ActiveTts | null = null;

  const stopTtsInternal = () => {
    const prev = activeTts;
    if (!prev) return;
    activeTts = null;
    generation++;
    bridge.stopNativeTts();
    // Notify the cancelled utterance so its UI playing indicator clears cleanly.
    prev.callbacks.onDone();
  };

  const cancelStt = (reason: SttCancelReason) => {
    const current = activeStt;
    if (!current) return;
    activeStt = null;
    generation++;
    bridge.abortNativeStt();
    if (reason === 'takeover') {
      current.callbacks.onTakenOver();
    }
    current.callbacks.onEnded();
  };

  const finalizeStt = (current: ActiveStt) => {
    activeStt = null;
    const text = current.latestText.trim();
    current.callbacks.onEnded();
    if (text) {
      current.callbacks.onFinalComplete(text);
    }
  };

  const beginStt = (callbacks: SttSessionCallbacks): number => {
    stopTtsInternal();
    if (activeStt) {
      const reason: SttCancelReason =
        activeStt.side !== callbacks.side ? 'takeover' : 'abort';
      cancelStt(reason);
    }
    const id = ++generation;
    const initial = callbacks.baseDraft.trim();
    activeStt = {
      id,
      side: callbacks.side,
      committedText: initial,
      latestText: initial,
      phase: 'listening',
      callbacks,
    };
    return id;
  };

  const stopStt = (sessionId?: number) => {
    if (!activeStt) return;
    if (sessionId !== undefined && activeStt.id !== sessionId) return;
    if (activeStt.phase !== 'listening') return;
    activeStt.phase = 'stopping';
    bridge.stopNativeStt();
  };

  const handleSttResult = (
    sessionId: number,
    transcript: string,
    isFinal: boolean,
  ) => {
    if (!activeStt || activeStt.id !== sessionId) return;
    const combined = combineDraft(activeStt.committedText, transcript);
    activeStt.latestText = combined;
    if (isFinal) {
      // Accumulate finalized segments for continuous dictation (e.g. Android 13+).
      activeStt.committedText = combined;
    }
    activeStt.callbacks.onDraft(combined);

    if (activeStt.phase === 'stopping' && isFinal) {
      finalizeStt(activeStt);
    }
  };

  const handleSttEnd = (sessionId: number) => {
    if (!activeStt || activeStt.id !== sessionId) return;
    finalizeStt(activeStt);
  };

  const handleSttError = (sessionId: number, errorCode: string) => {
    if (!activeStt || activeStt.id !== sessionId) return;
    const current = activeStt;
    activeStt = null;
    const category = classifySttError(errorCode);
    current.callbacks.onEnded();
    if (category !== 'quiet') {
      current.callbacks.onError(category);
    }
  };

  const beginTts = (callbacks: TtsSessionCallbacks): number => {
    if (activeStt) {
      cancelStt('tts');
    }
    stopTtsInternal();
    const id = ++generation;
    activeTts = { id, callbacks };
    return id;
  };

  const stopTts = () => {
    stopTtsInternal();
  };

  const handleTtsDone = (ttsId: number) => {
    if (!activeTts || activeTts.id !== ttsId) return;
    const current = activeTts;
    activeTts = null;
    current.callbacks.onDone();
  };

  const handleTtsError = (ttsId: number) => {
    if (!activeTts || activeTts.id !== ttsId) return;
    const current = activeTts;
    activeTts = null;
    current.callbacks.onError();
  };

  return {
    beginStt,
    stopStt,
    cancelStt,
    handleSttResult,
    handleSttEnd,
    handleSttError,
    beginTts,
    stopTts,
    handleTtsDone,
    handleTtsError,
    isCurrentStt: (sessionId: number) => activeStt?.id === sessionId,
    isCurrentTts: (ttsId: number) => activeTts?.id === ttsId,
    getActiveSttSide: (): Side | null => activeStt?.side ?? null,
    getActiveSttSessionId: (): number | null => activeStt?.id ?? null,
  };
}

export type NativeSttStartOptions = Readonly<{
  lang: string;
  interimResults: boolean;
  continuous: boolean;
}>;

export type NativeSttDriver = Readonly<{
  start: (options: NativeSttStartOptions) => void;
  stop: () => void;
  abort: () => void;
  onResult: (
    listener: (event: { transcript: string; isFinal: boolean }) => void,
  ) => void;
  onEnd: (listener: () => void) => void;
  onError: (listener: (errorCode: string) => void) => void;
}>;

type PendingStart = {
  sessionId: number;
  options: NativeSttStartOptions;
  onStartFailed: () => void;
};

/**
 * Coordinates native speech recognizer lifecycle with AudioSessionController so
 * asynchronous `aborted`/`end` events from a previous session never terminate
 * or corrupt a newly started session during microphone takeover.
 */
export function createNativeSttAdapter(
  driver: NativeSttDriver,
  controller: AudioSessionController,
) {
  let nativeSessionId: number | null = null;
  let awaitingNativeEnd = false;
  let pendingStart: PendingStart | null = null;
  let listenersBound = false;

  const launchNative = (req: PendingStart) => {
    if (!controller.isCurrentStt(req.sessionId)) return;
    nativeSessionId = req.sessionId;
    awaitingNativeEnd = false;
    try {
      driver.start(req.options);
    } catch {
      nativeSessionId = null;
      controller.cancelStt('abort');
      req.onStartFailed();
    }
  };

  const flushPendingAfterEnd = () => {
    awaitingNativeEnd = false;
    nativeSessionId = null;
    const next = pendingStart;
    pendingStart = null;
    if (next) {
      launchNative(next);
    }
  };

  const ensureListeners = () => {
    if (listenersBound) return;
    listenersBound = true;

    driver.onResult(({ transcript, isFinal }) => {
      if (awaitingNativeEnd || nativeSessionId === null) return;
      controller.handleSttResult(nativeSessionId, transcript, isFinal);
    });

    driver.onError((errorCode) => {
      if (awaitingNativeEnd) {
        return;
      }
      if (nativeSessionId === null) return;
      const sid = nativeSessionId;
      // Native recognizers still emit `end` after `error`; keep teardown active
      // until `end` arrives so an immediate retry queues cleanly instead of
      // being terminated by the previous session's trailing `end`.
      awaitingNativeEnd = true;
      nativeSessionId = null;
      controller.handleSttError(sid, errorCode);
    });

    driver.onEnd(() => {
      if (awaitingNativeEnd) {
        flushPendingAfterEnd();
        return;
      }
      if (nativeSessionId === null) return;
      const sid = nativeSessionId;
      nativeSessionId = null;
      controller.handleSttEnd(sid);
      // Flush any session queued after a stopped session already finalized on
      // its trailing result before native `end` arrived.
      flushPendingAfterEnd();
    });
  };

  const abortNativeIfRunning = () => {
    if (nativeSessionId !== null && !awaitingNativeEnd) {
      awaitingNativeEnd = true;
      nativeSessionId = null;
      driver.abort();
    }
  };

  const startDictation = (options: {
    side: Side;
    lang: LangCode;
    baseDraft: string;
    onDraft: (text: string) => void;
    onFinalComplete: (text: string) => void;
    onTakenOver: () => void;
    onError: (category: SttErrorCategory) => void;
    onEnded: () => void;
  }): number | null => {
    ensureListeners();

    const hadRunningNative = nativeSessionId !== null || awaitingNativeEnd;

    const sessionId = controller.beginStt({
      side: options.side,
      baseDraft: options.baseDraft,
      onDraft: options.onDraft,
      onFinalComplete: options.onFinalComplete,
      onTakenOver: options.onTakenOver,
      onError: options.onError,
      onEnded: options.onEnded,
    });

    const req: PendingStart = {
      sessionId,
      options: {
        lang: speechLocaleFor(options.lang),
        interimResults: true,
        continuous: true,
      },
      onStartFailed: () => options.onError('failed'),
    };

    if (hadRunningNative) {
      pendingStart = req;
      return sessionId;
    }

    launchNative(req);
    return controller.isCurrentStt(sessionId) ? sessionId : null;
  };

  const stopDictation = (sessionId: number) => {
    if (pendingStart?.sessionId === sessionId) {
      pendingStart = null;
      controller.handleSttEnd(sessionId);
      return;
    }
    controller.stopStt(sessionId);
  };

  const cancelDictation = (reason: SttCancelReason) => {
    pendingStart = null;
    controller.cancelStt(reason);
  };

  return {
    startDictation,
    stopDictation,
    cancelDictation,
    abortNativeIfRunning,
  };
}
