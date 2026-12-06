export type Phase1LangCode = 'KO' | 'EN-US';

/** Matches the 5,000-character limit enforced by POST /api/translate/check. */
export const MAX_DRAFT_CHARS = 5000;

export type CheckErrorKind =
  'key' | 'rate' | 'connection' | 'fail' | 'too_long';

export type CheckedTurn = Readonly<{
  originalText: string;
  sourceLang: Phase1LangCode;
  targetLang: Phase1LangCode;
  translatedText: string;
  backTranslatedText: string;
}>;

export type DraftState = Readonly<{
  draft: string;
  sourceLang: Phase1LangCode;
  targetLang: Phase1LangCode;
  version: number;
  checkingRequestVersion: number | null;
  checkedTurn: CheckedTurn | null;
  error: CheckErrorKind | null;
}>;

export function createDraftState(
  sourceLang: Phase1LangCode,
  targetLang: Phase1LangCode,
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
  sourceLang: Phase1LangCode,
  targetLang: Phase1LangCode,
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

export function beginTranslationCheck(state: DraftState): {
  nextState: DraftState;
  requestVersion: number;
  input: {
    text: string;
    sourceLang: Phase1LangCode;
    targetLang: Phase1LangCode;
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
  result: { translatedText: string; backTranslatedText: string },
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
  if (state.checkingRequestVersion !== null) return false;
  if (!state.checkedTurn) return false;
  const trimmed = state.draft.trim();
  if (!trimmed) return false;
  return (
    state.checkedTurn.originalText === trimmed &&
    state.checkedTurn.sourceLang === state.sourceLang &&
    state.checkedTurn.targetLang === state.targetLang
  );
}

export function approveCheckedTurn(
  state: DraftState,
): { turn: CheckedTurn; nextState: DraftState } | null {
  if (!canApproveTurn(state) || !state.checkedTurn) return null;
  return {
    turn: state.checkedTurn,
    nextState: {
      ...state,
      draft: '',
      version: state.version + 1,
      checkingRequestVersion: null,
      checkedTurn: null,
      error: null,
    },
  };
}

export function classifyCheckError(err: unknown): CheckErrorKind {
  const status = (err as { status?: number } | null)?.status;
  if (status === 503) return 'key';
  if (status === 429) return 'rate';
  if (err instanceof TypeError && status === undefined) return 'connection';
  return 'fail';
}
