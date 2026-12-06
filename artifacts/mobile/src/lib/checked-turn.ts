export type LangCode = string;

/** Matches the 5,000-character limit enforced by POST /api/translate/check. */
export const MAX_DRAFT_CHARS = 5000;

export type CheckErrorKind =
  'key' | 'rate' | 'connection' | 'fail' | 'too_long';

export type CheckedTurn = Readonly<{
  originalText: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  translatedText: string;
  backTranslatedText: string;
  checkToken?: string;
  idempotencyKey: string;
}>;

export type DraftState = Readonly<{
  draft: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  version: number;
  checkingRequestVersion: number | null;
  checkedTurn: CheckedTurn | null;
  error: CheckErrorKind | null;
}>;

let turnCounter = 0;

function nextIdempotencyKey(): string {
  turnCounter += 1;
  return `m-${Date.now().toString(36)}-${turnCounter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDraftState(
  sourceLang: LangCode,
  targetLang: LangCode,
): DraftState {
  return {
    draft: '',
    sourceLang,
    targetLang,
    version: 0,
    checkingRequestVersion: null,
    checkedTurn: null,
    error: null,
  };
}

export function updateDraftText(
  state: DraftState,
  nextDraft: string,
): DraftState {
  if (nextDraft === state.draft) return state;
  return {
    ...state,
    draft: nextDraft,
    version: state.version + 1,
    checkingRequestVersion: null,
    checkedTurn: null,
    error: null,
  };
}

export function updateDraftLanguages(
  state: DraftState,
  sourceLang: LangCode,
  targetLang: LangCode,
): DraftState {
  if (state.sourceLang === sourceLang && state.targetLang === targetLang) {
    return state;
  }
  return {
    ...state,
    sourceLang,
    targetLang,
    version: state.version + 1,
    checkingRequestVersion: null,
    checkedTurn: null,
    error: null,
  };
}

export function clearDraft(state: DraftState): DraftState {
  return {
    ...state,
    draft: '',
    version: state.version + 1,
    checkingRequestVersion: null,
    checkedTurn: null,
    error: null,
  };
}

/**
 * Drops an expired check result while keeping the speaker's draft text intact
 * so they can re-run translation check without retyping.
 */
export function invalidateCheckedTurn(state: DraftState): DraftState {
  return {
    ...state,
    version: state.version + 1,
    checkingRequestVersion: null,
    checkedTurn: null,
    error: null,
  };
}

export function beginTranslationCheck(state: DraftState): {
  nextState: DraftState;
  requestVersion: number;
  input: {
    text: string;
    sourceLang: LangCode;
    targetLang: LangCode;
  };
} | null {
  const trimmed = state.draft.trim();
  if (!trimmed || trimmed.length > MAX_DRAFT_CHARS) return null;
  const requestVersion = state.version;
  return {
    nextState: {
      ...state,
      checkingRequestVersion: requestVersion,
      checkedTurn: null,
      error: null,
    },
    requestVersion,
    input: {
      text: trimmed,
      sourceLang: state.sourceLang,
      targetLang: state.targetLang,
    },
  };
}

export function isDraftTooLong(state: DraftState): boolean {
  return state.draft.trim().length > MAX_DRAFT_CHARS;
}

export function applyTranslationCheckSuccess(
  state: DraftState,
  requestVersion: number,
  result: {
    translatedText: string;
    backTranslatedText: string;
    checkToken?: string;
    idempotencyKey?: string;
  },
): DraftState {
  if (
    state.version !== requestVersion ||
    state.checkingRequestVersion !== requestVersion
  ) {
    return state;
  }
  const trimmed = state.draft.trim();
  if (!trimmed) return state;

  const turn: CheckedTurn = Object.freeze({
    originalText: trimmed,
    sourceLang: state.sourceLang,
    targetLang: state.targetLang,
    translatedText: result.translatedText,
    backTranslatedText: result.backTranslatedText,
    ...(result.checkToken ? { checkToken: result.checkToken } : {}),
    idempotencyKey: result.idempotencyKey ?? nextIdempotencyKey(),
  });

  return {
    ...state,
    checkingRequestVersion: null,
    checkedTurn: turn,
    error: null,
  };
}

export function applyTranslationCheckError(
  state: DraftState,
  requestVersion: number,
  error: CheckErrorKind,
): DraftState {
  if (
    state.version !== requestVersion ||
    state.checkingRequestVersion !== requestVersion
  ) {
    return state;
  }
  return {
    ...state,
    checkingRequestVersion: null,
    checkedTurn: null,
    error,
  };
}

export function canApproveTurn(state: DraftState): boolean {
  if (!state.checkedTurn || state.checkingRequestVersion !== null) {
    return false;
  }
  return (
    state.checkedTurn.originalText === state.draft.trim() &&
    state.checkedTurn.sourceLang === state.sourceLang &&
    state.checkedTurn.targetLang === state.targetLang
  );
}

export function approveCheckedTurn(state: DraftState): {
  turn: CheckedTurn;
  nextState: DraftState;
} | null {
  if (!canApproveTurn(state) || !state.checkedTurn) return null;
  return {
    turn: state.checkedTurn,
    nextState: clearDraft(state),
  };
}

export function classifyCheckError(err: unknown): CheckErrorKind {
  const status =
    err && typeof err === 'object' && 'status' in err
      ? (err as { status?: unknown }).status
      : undefined;
  if (status === 503) return 'key';
  if (status === 429) return 'rate';
  if (status === 502) return 'fail';
  return 'connection';
}
