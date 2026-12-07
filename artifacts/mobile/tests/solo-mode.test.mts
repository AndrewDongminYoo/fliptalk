import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  FALLBACK_LANGUAGES,
  languageDirection,
  parseConversationMode,
} from '@workspace/shared';
import { createAudioSessionController } from '../src/lib/audio-session.ts';
import {
  applyTranslationCheckSuccess,
  beginTranslationCheck,
  createDraftState,
  invalidateCheckedTurn,
  updateDraftText,
} from '../src/lib/checked-turn.ts';
import {
  isDirectPartnerTurn,
  resolveSoloUiLabels,
  shouldAutoPlayAfterSave,
  toggleConversationMode,
} from '../src/lib/solo-mode.ts';

describe('one-person read-aloud mode helpers', () => {
  test('parses and toggles split/solo conversation mode', () => {
    assert.equal(parseConversationMode(null), 'split');
    assert.equal(parseConversationMode('unknown'), 'split');
    assert.equal(parseConversationMode('solo'), 'solo');
    assert.equal(toggleConversationMode('split'), 'solo');
    assert.equal(toggleConversationMode('solo'), 'split');
  });

  test('auto-plays only after saving the owner turn in solo mode', () => {
    assert.equal(shouldAutoPlayAfterSave('solo', 'bottom'), true);
    assert.equal(shouldAutoPlayAfterSave('solo', 'top'), false);
    assert.equal(shouldAutoPlayAfterSave('split', 'bottom'), false);
    assert.equal(shouldAutoPlayAfterSave('split', 'top'), false);
  });

  test('routes partner turns directly without approval only in solo mode', () => {
    assert.equal(isDirectPartnerTurn('solo', 'top'), true);
    assert.equal(isDirectPartnerTurn('solo', 'bottom'), false);
    assert.equal(isDirectPartnerTurn('split', 'top'), false);
    assert.equal(isDirectPartnerTurn('split', 'bottom'), false);
  });

  test('resolves complete solo UI labels for all 20 selectable languages and Arabic RTL', () => {
    for (const lang of FALLBACK_LANGUAGES) {
      const labels = resolveSoloUiLabels(lang.code);
      assert.ok(labels.soloMode.trim().length > 0, `soloMode for ${lang.code}`);
      assert.ok(
        labels.splitMode.trim().length > 0,
        `splitMode for ${lang.code}`,
      );
      assert.ok(
        labels.partnerTurn.trim().length > 0,
        `partnerTurn for ${lang.code}`,
      );
      assert.ok(
        labels.speechUnavailable.trim().length > 0,
        `speechUnavailable for ${lang.code}`,
      );
    }
    assert.equal(languageDirection('AR'), 'rtl');
    assert.equal(languageDirection('KO'), 'ltr');
  });

  test('audio session stops active auto-playback when partner or owner mic starts, and stops STT on manual replay', () => {
    let sttAborts = 0;
    let ttsStops = 0;
    let ttsDoneCount = 0;
    let sttTakenOver = 0;

    const controller = createAudioSessionController({
      stopNativeStt: () => {},
      abortNativeStt: () => {
        sttAborts += 1;
      },
      stopNativeTts: () => {
        ttsStops += 1;
      },
    });

    // 1. Owner sends in solo mode -> auto-playback starts.
    const ttsId = controller.beginTts({
      onDone: () => {
        ttsDoneCount += 1;
      },
      onError: () => {},
    });
    assert.equal(controller.isCurrentTts(ttsId), true);

    // 2. Partner starts microphone -> active TTS stops immediately.
    const partnerSttId = controller.beginStt({
      side: 'top',
      baseDraft: '',
      onDraft: () => {},
      onFinalComplete: () => {},
      onTakenOver: () => {
        sttTakenOver += 1;
      },
      onError: () => {},
      onEnded: () => {},
    });
    assert.equal(ttsStops, 1);
    assert.equal(ttsDoneCount, 1);
    assert.equal(controller.isCurrentTts(ttsId), false);
    assert.equal(controller.getActiveSttSide(), 'top');
    assert.ok(partnerSttId > 0);

    // 3. Owner taps manual replay -> active partner STT aborts immediately.
    const replayId = controller.beginTts({
      onDone: () => {},
      onError: () => {},
    });
    assert.equal(sttAborts, 1);
    assert.equal(sttTakenOver, 0);
    assert.equal(controller.getActiveSttSide(), null);
    assert.equal(controller.isCurrentTts(replayId), true);
  });

  test('restarting dictation invalidates an in-flight partner check while preserving baseDraft', () => {
    let state = updateDraftText(createDraftState('EN-US', 'KO'), 'Hello');
    const started = beginTranslationCheck(state);
    assert.ok(started);
    state = started.nextState;

    // Partner restarts microphone before the in-flight check resolves.
    const restarted = invalidateCheckedTurn(state);
    assert.equal(restarted.draft, 'Hello');
    assert.equal(restarted.checkingRequestVersion, null);
    assert.ok(restarted.version > started.requestVersion);

    // Late check response from before restart must be discarded and not produce a CheckedTurn.
    const afterLateResponse = applyTranslationCheckSuccess(
      restarted,
      started.requestVersion,
      {
        translatedText: '안녕하세요',
        backTranslatedText: 'Hello',
        checkToken: 'tok-stale',
      },
    );
    assert.equal(afterLateResponse.checkedTurn, null);
    assert.equal(afterLateResponse.version, restarted.version);
  });
});
