import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifySttError,
  createAudioSessionController,
  createNativeSttAdapter,
  selectVoiceIdentifier,
  speechLocaleFor,
  type NativeSttStartOptions,
} from '../src/lib/audio-session.ts';

describe('AudioSessionController', () => {
  it('accepts final recognition result after normal stop() before triggering completion once', () => {
    const nativeCalls: string[] = [];
    const controller = createAudioSessionController({
      stopNativeStt: () => nativeCalls.push('stt.stop'),
      abortNativeStt: () => nativeCalls.push('stt.abort'),
      stopNativeTts: () => nativeCalls.push('tts.stop'),
    });

    const drafts: string[] = [];
    const completed: string[] = [];
    const sessionId = controller.beginStt({
      side: 'bottom',
      baseDraft: '',
      onDraft: (text) => drafts.push(text),
      onFinalComplete: (text) => completed.push(text),
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });

    controller.handleSttResult(sessionId, '내일은 안 되고', false);
    assert.deepEqual(drafts, ['내일은 안 되고']);

    // Normal stop waits for trailing final transcript before completing.
    controller.stopStt(sessionId);
    assert.deepEqual(nativeCalls, ['stt.stop']);
    assert.deepEqual(completed, []);

    controller.handleSttResult(sessionId, '내일은 안 되고 모레는 돼요', true);
    assert.deepEqual(drafts, ['내일은 안 되고', '내일은 안 되고 모레는 돼요']);
    assert.deepEqual(completed, ['내일은 안 되고 모레는 돼요']);

    // Subsequent end event does not fire completion a second time.
    controller.handleSttEnd(sessionId);
    assert.deepEqual(completed, ['내일은 안 되고 모레는 돼요']);
  });

  it('accumulates finalized segments during continuous dictation (Android 13+)', () => {
    const controller = createAudioSessionController({
      stopNativeStt: () => {},
      abortNativeStt: () => {},
      stopNativeTts: () => {},
    });

    const drafts: string[] = [];
    const completed: string[] = [];
    const sessionId = controller.beginStt({
      side: 'bottom',
      baseDraft: '',
      onDraft: (text) => drafts.push(text),
      onFinalComplete: (text) => completed.push(text),
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });

    // Segment 1 finalizes.
    controller.handleSttResult(sessionId, '내일은 안 되고', true);
    // Segment 2 arrives as interim then final.
    controller.handleSttResult(sessionId, '모레는', false);
    controller.handleSttResult(sessionId, '모레는 돼요', true);
    controller.stopStt(sessionId);
    controller.handleSttEnd(sessionId);

    assert.deepEqual(drafts, [
      '내일은 안 되고',
      '내일은 안 되고 모레는',
      '내일은 안 되고 모레는 돼요',
    ]);
    assert.deepEqual(completed, ['내일은 안 되고 모레는 돼요']);
  });

  it('completes with last interim draft when end arrives without an isFinal result after normal stop()', () => {
    const controller = createAudioSessionController({
      stopNativeStt: () => {},
      abortNativeStt: () => {},
      stopNativeTts: () => {},
    });

    const completed: string[] = [];
    const sessionId = controller.beginStt({
      side: 'bottom',
      baseDraft: '안녕',
      onDraft: () => {},
      onFinalComplete: (text) => completed.push(text),
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });

    controller.handleSttResult(sessionId, '하세요', false);
    controller.stopStt(sessionId);
    controller.handleSttEnd(sessionId);

    assert.deepEqual(completed, ['안녕 하세요']);
  });

  it('discards late callbacks after cancel (manual edit, send, clear, or abort)', () => {
    const nativeCalls: string[] = [];
    const controller = createAudioSessionController({
      stopNativeStt: () => nativeCalls.push('stt.stop'),
      abortNativeStt: () => nativeCalls.push('stt.abort'),
      stopNativeTts: () => nativeCalls.push('tts.stop'),
    });

    const drafts: string[] = [];
    const completed: string[] = [];
    const sessionId = controller.beginStt({
      side: 'bottom',
      baseDraft: '',
      onDraft: (text) => drafts.push(text),
      onFinalComplete: (text) => completed.push(text),
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });

    controller.handleSttResult(sessionId, '부분', false);
    controller.cancelStt('manual_edit');
    assert.deepEqual(nativeCalls, ['stt.abort']);

    // Late final result and end must be ignored completely.
    controller.handleSttResult(sessionId, '늦은 최종 결과', true);
    controller.handleSttEnd(sessionId);
    assert.deepEqual(drafts, ['부분']);
    assert.deepEqual(completed, []);
  });

  it('notifies cancelled TTS onDone exactly once and arbitrates STT/TTS exclusivity', () => {
    const nativeCalls: string[] = [];
    const controller = createAudioSessionController({
      stopNativeStt: () => nativeCalls.push('stt.stop'),
      abortNativeStt: () => nativeCalls.push('stt.abort'),
      stopNativeTts: () => nativeCalls.push('tts.stop'),
    });

    const ttsDone: number[] = [];
    const tts1 = controller.beginTts({
      onDone: () => ttsDone.push(1),
      onError: () => {},
    });
    assert.equal(controller.isCurrentTts(tts1), true);

    // Starting STT stops active TTS and clears its UI indicator via onDone once.
    const sttId = controller.beginStt({
      side: 'bottom',
      baseDraft: '',
      onDraft: () => {},
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });
    assert.deepEqual(nativeCalls, ['tts.stop']);
    assert.equal(controller.isCurrentTts(tts1), false);
    assert.deepEqual(ttsDone, [1]);

    // Late native onStopped for tts1 must not double-fire onDone.
    controller.handleTtsDone(tts1);
    assert.deepEqual(ttsDone, [1]);

    // Starting TTS cancels active STT.
    const tts2 = controller.beginTts({
      onDone: () => ttsDone.push(2),
      onError: () => {},
    });
    assert.deepEqual(nativeCalls, ['tts.stop', 'stt.abort']);
    assert.equal(controller.isCurrentStt(sttId), false);
    assert.equal(controller.isCurrentTts(tts2), true);
    controller.handleTtsDone(tts2);
    assert.deepEqual(ttsDone, [1, 2]);
  });

  it('waits for previous native session end before launching takeover recognizer in NativeSttAdapter', () => {
    const events: string[] = [];
    let emitResult: (e: {
      transcript: string;
      isFinal: boolean;
    }) => void = () => {};
    let emitEnd: () => void = () => {};
    let emitError: (code: string) => void = () => {};

    let abortHandler: (() => void) | null = null;
    const controller = createAudioSessionController({
      stopNativeStt: () => events.push('stop'),
      abortNativeStt: () => {
        abortHandler?.();
      },
      stopNativeTts: () => events.push('tts.stop'),
    });

    const adapter = createNativeSttAdapter(
      {
        start: (opts: NativeSttStartOptions) =>
          events.push(`start:${opts.lang}`),
        stop: () => events.push('stop'),
        abort: () => events.push('abort'),
        onResult: (l) => {
          emitResult = l;
        },
        onEnd: (l) => {
          emitEnd = l;
        },
        onError: (l) => {
          emitError = l;
        },
      },
      controller,
    );
    abortHandler = () => adapter.abortNativeIfRunning();

    let bottomTakenOver = false;
    const bottomDrafts: string[] = [];
    adapter.startDictation({
      side: 'bottom',
      lang: 'KO',
      baseDraft: '',
      onDraft: (t) => bottomDrafts.push(t),
      onFinalComplete: () => {},
      onTakenOver: () => {
        bottomTakenOver = true;
      },
      onError: () => {},
      onEnded: () => {},
    });
    assert.deepEqual(events, ['start:ko-KR']);

    // Top half takes over while bottom native session is still running.
    const topDrafts: string[] = [];
    const topErrors: string[] = [];
    const topSession = adapter.startDictation({
      side: 'top',
      lang: 'EN-US',
      baseDraft: '',
      onDraft: (t) => topDrafts.push(t),
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: (e) => topErrors.push(e),
      onEnded: () => {},
    });
    assert.ok(topSession !== null);
    assert.equal(bottomTakenOver, true);
    // Native start for en-US must wait until previous session ends.
    assert.deepEqual(events, ['start:ko-KR', 'abort']);

    // Cancelling or replacing the queued takeover before `end` arrives must NOT
    // call native abort() a second time.
    adapter.cancelDictation('manual_edit');
    const topRetry = adapter.startDictation({
      side: 'top',
      lang: 'EN-US',
      baseDraft: '',
      onDraft: (t) => topDrafts.push(t),
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: (e) => topErrors.push(e),
      onEnded: () => {},
    });
    assert.ok(topRetry !== null);
    assert.deepEqual(events, ['start:ko-KR', 'abort']);

    // Previous session fires async aborted error + stale result + end.
    emitError('aborted');
    emitResult({ transcript: 'stale bottom', isFinal: true });
    assert.deepEqual(topErrors, []);
    assert.deepEqual(topDrafts, []);

    emitEnd();
    assert.deepEqual(events, ['start:ko-KR', 'abort', 'start:en-US']);

    // Now the new top session receives its transcript cleanly.
    emitResult({ transcript: 'See you the day after tomorrow', isFinal: true });
    assert.deepEqual(topDrafts, ['See you the day after tomorrow']);
    assert.deepEqual(bottomDrafts, []);
  });

  it('queues an immediate retry after native error until trailing end arrives', () => {
    const events: string[] = [];
    let emitResult: (e: {
      transcript: string;
      isFinal: boolean;
    }) => void = () => {};
    let emitEnd: () => void = () => {};
    let emitError: (code: string) => void = () => {};

    let abortHandler: (() => void) | null = null;
    const controller = createAudioSessionController({
      stopNativeStt: () => events.push('stop'),
      abortNativeStt: () => {
        abortHandler?.();
      },
      stopNativeTts: () => events.push('tts.stop'),
    });

    const adapter = createNativeSttAdapter(
      {
        start: (opts: NativeSttStartOptions) =>
          events.push(`start:${opts.lang}`),
        stop: () => events.push('stop'),
        abort: () => events.push('abort'),
        onResult: (l) => {
          emitResult = l;
        },
        onEnd: (l) => {
          emitEnd = l;
        },
        onError: (l) => {
          emitError = l;
        },
      },
      controller,
    );
    abortHandler = () => adapter.abortNativeIfRunning();

    const firstErrors: string[] = [];
    adapter.startDictation({
      side: 'bottom',
      lang: 'KO',
      baseDraft: '',
      onDraft: () => {},
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: (e) => firstErrors.push(e),
      onEnded: () => {},
    });
    assert.deepEqual(events, ['start:ko-KR']);

    // Native emits network error before trailing `end`.
    emitError('network');
    assert.deepEqual(firstErrors, ['failed']);

    // Immediate retry before `end` must queue rather than launch early.
    const retryDrafts: string[] = [];
    const retrySession = adapter.startDictation({
      side: 'bottom',
      lang: 'KO',
      baseDraft: '',
      onDraft: (t) => retryDrafts.push(t),
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });
    assert.ok(retrySession !== null);
    assert.deepEqual(events, ['start:ko-KR']);

    // Trailing `end` from the errored session launches the queued retry.
    emitEnd();
    assert.deepEqual(events, ['start:ko-KR', 'start:ko-KR']);
    assert.equal(controller.isCurrentStt(retrySession), true);

    emitResult({ transcript: '다시 말해요', isFinal: true });
    assert.deepEqual(retryDrafts, ['다시 말해요']);
  });

  it('flushes a queued dictation started after stop()+final result before native end', () => {
    const events: string[] = [];
    let emitResult: (e: {
      transcript: string;
      isFinal: boolean;
    }) => void = () => {};
    let emitEnd: () => void = () => {};

    let abortHandler: (() => void) | null = null;
    const controller = createAudioSessionController({
      stopNativeStt: () => events.push('stop'),
      abortNativeStt: () => {
        abortHandler?.();
      },
      stopNativeTts: () => events.push('tts.stop'),
    });

    const adapter = createNativeSttAdapter(
      {
        start: (opts: NativeSttStartOptions) =>
          events.push(`start:${opts.lang}`),
        stop: () => events.push('stop'),
        abort: () => events.push('abort'),
        onResult: (l) => {
          emitResult = l;
        },
        onEnd: (l) => {
          emitEnd = l;
        },
        onError: () => {},
      },
      controller,
    );
    abortHandler = () => adapter.abortNativeIfRunning();

    const firstCompleted: string[] = [];
    const firstSession = adapter.startDictation({
      side: 'bottom',
      lang: 'KO',
      baseDraft: '',
      onDraft: () => {},
      onFinalComplete: (t) => firstCompleted.push(t),
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });
    assert.ok(firstSession !== null);

    // Normal stop followed by final result (before native `end`).
    adapter.stopDictation(firstSession);
    emitResult({ transcript: '내일은 안 돼요', isFinal: true });
    assert.deepEqual(firstCompleted, ['내일은 안 돼요']);

    // Partner starts speaking before the first recognizer emits native `end`.
    const secondDrafts: string[] = [];
    const secondSession = adapter.startDictation({
      side: 'top',
      lang: 'EN-US',
      baseDraft: '',
      onDraft: (t) => secondDrafts.push(t),
      onFinalComplete: () => {},
      onTakenOver: () => {},
      onError: () => {},
      onEnded: () => {},
    });
    assert.ok(secondSession !== null);
    assert.deepEqual(events, ['start:ko-KR', 'stop']);

    // Native `end` of the normally stopped session flushes the queued start.
    emitEnd();
    assert.deepEqual(events, ['start:ko-KR', 'stop', 'start:en-US']);
    assert.equal(controller.isCurrentStt(secondSession), true);

    emitResult({ transcript: 'How about Friday?', isFinal: true });
    assert.deepEqual(secondDrafts, ['How about Friday?']);
  });

  it('classifies native STT error codes and selects matching TTS voices', () => {
    assert.equal(classifySttError('not-allowed'), 'blocked');
    assert.equal(classifySttError('service-not-allowed'), 'blocked');
    assert.equal(classifySttError('aborted'), 'quiet');
    assert.equal(classifySttError('no-speech'), 'quiet');
    assert.equal(classifySttError('speech-timeout'), 'quiet');
    assert.equal(classifySttError('network'), 'failed');
    assert.equal(classifySttError('language-not-supported'), 'failed');

    assert.equal(speechLocaleFor('KO'), 'ko-KR');
    assert.equal(speechLocaleFor('EN-US'), 'en-US');

    const voices = [
      { identifier: 'en-gb-1', language: 'en-GB' },
      { identifier: 'en-us-1', language: 'en-US' },
      { identifier: 'ko-kr-1', language: 'ko-KR' },
    ];
    assert.equal(selectVoiceIdentifier(voices, 'en-US'), 'en-us-1');
    assert.equal(selectVoiceIdentifier(voices, 'ko-KR'), 'ko-kr-1');
    assert.equal(selectVoiceIdentifier(voices, 'en-AU'), 'en-gb-1');
    assert.equal(selectVoiceIdentifier(voices, 'ja-JP'), undefined);
  });
});
