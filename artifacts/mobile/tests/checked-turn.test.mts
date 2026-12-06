import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyTranslationCheckError,
  applyTranslationCheckSuccess,
  approveCheckedTurn,
  beginTranslationCheck,
  canApproveTurn,
  clearDraft,
  createDraftState,
  isDraftTooLong,
  MAX_DRAFT_CHARS,
  updateDraftLanguages,
  updateDraftText,
} from '../src/lib/checked-turn.ts';

describe('CheckedTurn state machine', () => {
  it('approves the exact checked snapshot without relying on external language state', () => {
    let state = createDraftState('KO', 'EN-US');
    state = updateDraftText(state, '  내일은 안 되고 모레는 돼요  ');
    const started = beginTranslationCheck(state);
    assert.ok(started);
    state = started.nextState;
    assert.equal(canApproveTurn(state), false);

    state = applyTranslationCheckSuccess(state, started.requestVersion, {
      translatedText: "Tomorrow doesn't work, the day after tomorrow does.",
      backTranslatedText: '내일은 안 되고 모레는 됩니다.',
    });
    assert.equal(canApproveTurn(state), true);

    const approved = approveCheckedTurn(state);
    assert.ok(approved);
    assert.equal(typeof approved.turn.idempotencyKey, 'string');
    assert.ok(approved.turn.idempotencyKey.length > 0);
    assert.deepEqual(
      {
        originalText: approved.turn.originalText,
        sourceLang: approved.turn.sourceLang,
        targetLang: approved.turn.targetLang,
        translatedText: approved.turn.translatedText,
        backTranslatedText: approved.turn.backTranslatedText,
      },
      {
        originalText: '내일은 안 되고 모레는 돼요',
        sourceLang: 'KO',
        targetLang: 'EN-US',
        translatedText: "Tomorrow doesn't work, the day after tomorrow does.",
        backTranslatedText: '내일은 안 되고 모레는 됩니다.',
      },
    );
    assert.equal(Object.isFrozen(approved.turn), true);
    assert.equal(approved.nextState.draft, '');
    assert.equal(approved.nextState.checkedTurn, null);
    assert.equal(canApproveTurn(approved.nextState), false);
  });

  it('invalidates CheckedTurn immediately when draft text or language pair changes', () => {
    let state = createDraftState('KO', 'EN-US');
    state = updateDraftText(state, '내일 만나요');
    const started = beginTranslationCheck(state);
    assert.ok(started);
    state = applyTranslationCheckSuccess(
      started.nextState,
      started.requestVersion,
      {
        translatedText: 'See you tomorrow',
        backTranslatedText: '내일 봐요',
      },
    );
    assert.equal(canApproveTurn(state), true);

    const edited = updateDraftText(state, '모레 만나요');
    assert.equal(edited.checkedTurn, null);
    assert.equal(canApproveTurn(edited), false);
    assert.equal(approveCheckedTurn(edited), null);

    const swapped = updateDraftLanguages(state, 'EN-US', 'KO');
    assert.equal(swapped.checkedTurn, null);
    assert.equal(canApproveTurn(swapped), false);
    assert.equal(approveCheckedTurn(swapped), null);
  });

  it('discards stale in-flight check responses arriving after a draft edit or language change', () => {
    let state = createDraftState('KO', 'EN-US');
    state = updateDraftText(state, '내일 돼요');
    const first = beginTranslationCheck(state);
    assert.ok(first);

    // User edits before the first response arrives.
    let edited = updateDraftText(first.nextState, '내일은 안 돼요');
    edited = applyTranslationCheckSuccess(edited, first.requestVersion, {
      translatedText: 'Tomorrow works',
      backTranslatedText: '내일 됩니다',
    });
    assert.equal(edited.checkedTurn, null);
    assert.equal(canApproveTurn(edited), false);

    // Stale error must also be discarded.
    const afterStaleErr = applyTranslationCheckError(
      edited,
      first.requestVersion,
      'connection',
    );
    assert.equal(afterStaleErr.error, null);

    // Clearing a draft invalidates an in-flight check as well.
    const second = beginTranslationCheck(edited);
    assert.ok(second);
    const cleared = clearDraft(second.nextState);
    const afterClearedResp = applyTranslationCheckSuccess(
      cleared,
      second.requestVersion,
      {
        translatedText: "Tomorrow doesn't work",
        backTranslatedText: '내일은 안 됩니다',
      },
    );
    assert.equal(afterClearedResp.checkedTurn, null);
    assert.equal(canApproveTurn(afterClearedResp), false);
  });

  it('refuses to start a check for blank or over-limit drafts', () => {
    const blank = updateDraftText(createDraftState('KO', 'EN-US'), '   \n\t ');
    assert.equal(beginTranslationCheck(blank), null);
    assert.equal(isDraftTooLong(blank), false);

    const overLimit = updateDraftText(
      createDraftState('KO', 'EN-US'),
      'a'.repeat(MAX_DRAFT_CHARS + 1),
    );
    assert.equal(isDraftTooLong(overLimit), true);
    assert.equal(beginTranslationCheck(overLimit), null);
  });
});
