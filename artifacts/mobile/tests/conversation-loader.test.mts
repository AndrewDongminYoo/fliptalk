import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DEFAULT_LANGUAGE_PAIR,
  FALLBACK_LANGUAGES,
  labelsFor,
  languageDirection,
  parseConversationMode,
  resolveLanguagePair,
} from '@workspace/shared';
import {
  applyTranslationCheckSuccess,
  beginTranslationCheck,
  createDraftState,
  invalidateCheckedTurn,
  updateDraftText,
} from '../src/lib/checked-turn.ts';
import {
  isConversationFullError,
  isInvalidCheckTokenError,
  isSessionExpiredError,
  resolveConversationLoadAction,
} from '../src/lib/conversation-loader.ts';

describe('error-aware conversation loading', () => {
  test('only creates a new conversation when rememberedId is missing or 404', () => {
    assert.equal(
      resolveConversationLoadAction({
        rememberedId: null,
        queryStatus: 'pending',
        error: null,
      }),
      'create_new',
    );
    assert.equal(
      resolveConversationLoadAction({
        rememberedId: 42,
        queryStatus: 'error',
        error: { status: 404 },
      }),
      'create_new',
    );
  });

  test('returns session_expired on 401 and retryable_error on 5xx or network error', () => {
    assert.equal(
      resolveConversationLoadAction({
        rememberedId: 42,
        queryStatus: 'error',
        error: { status: 401, data: { code: 'session_expired' } },
      }),
      'session_expired',
    );
    assert.equal(
      resolveConversationLoadAction({
        rememberedId: 42,
        queryStatus: 'error',
        error: { status: 503 },
      }),
      'retryable_error',
    );
    assert.equal(
      resolveConversationLoadAction({
        rememberedId: 42,
        queryStatus: 'error',
        error: new TypeError('Network request failed'),
      }),
      'retryable_error',
    );
  });

  test('classifies session_expired and conversation_full errors accurately', () => {
    assert.equal(
      isSessionExpiredError({ status: 401, data: { code: 'session_expired' } }),
      true,
    );
    assert.equal(isSessionExpiredError({ status: 401 }), false);
    assert.equal(
      isConversationFullError({
        status: 409,
        data: { code: 'conversation_full' },
      }),
      true,
    );
    assert.equal(isConversationFullError({ status: 500 }), false);
  });
});

describe('shared 20-language catalog, RTL, and checkToken/idempotencyKey', () => {
  test('exposes all 20 DeepL languages with per-language RTL direction', () => {
    assert.equal(FALLBACK_LANGUAGES.length, 20);
    assert.equal(languageDirection('AR'), 'rtl');
    assert.equal(languageDirection('KO'), 'ltr');
    assert.equal(languageDirection('EN-US'), 'ltr');
    assert.ok(labelsFor('AR').approve.length > 0);
    assert.equal(parseConversationMode('solo'), 'solo');
    assert.equal(parseConversationMode(null), 'split');
    assert.deepEqual(
      resolveLanguagePair(
        { topLang: 'AR', bottomLang: 'KO' },
        FALLBACK_LANGUAGES,
      ),
      { topLang: 'AR', bottomLang: 'KO' },
    );
    assert.deepEqual(
      resolveLanguagePair(
        { topLang: 'XX', bottomLang: 'KO' },
        FALLBACK_LANGUAGES,
      ),
      DEFAULT_LANGUAGE_PAIR,
    );
  });

  test('carries checkToken and stable idempotencyKey on CheckedTurn', () => {
    const initial = updateDraftText(createDraftState('AR', 'KO'), 'مرحبا');
    const started = beginTranslationCheck(initial);
    assert.ok(started);
    const checked = applyTranslationCheckSuccess(
      started.nextState,
      started.requestVersion,
      {
        translatedText: '안녕하세요',
        backTranslatedText: 'مرحبا',
        checkToken: 'signed.check.token',
        idempotencyKey: 'turn-fixed-key',
      },
    );
    assert.equal(checked.checkedTurn?.checkToken, 'signed.check.token');
    assert.equal(checked.checkedTurn?.idempotencyKey, 'turn-fixed-key');

    // Invalidating an expired check keeps the draft intact so the speaker can re-check.
    assert.equal(
      isInvalidCheckTokenError({
        status: 400,
        data: { code: 'invalid_check_token' },
      }),
      true,
    );
    const invalidated = invalidateCheckedTurn(checked);
    assert.equal(invalidated.draft, 'مرحبا');
    assert.equal(invalidated.checkedTurn, null);
    assert.ok(beginTranslationCheck(invalidated));
  });
});
