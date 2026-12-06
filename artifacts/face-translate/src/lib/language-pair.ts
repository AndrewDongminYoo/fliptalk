import {
  DEFAULT_LANGUAGE_PAIR,
  LANGUAGE_PAIR_STORAGE_KEY,
  parseLanguagePair,
  resolveLanguagePair,
  serializeLanguagePair,
  type LanguagePair,
} from '@workspace/shared';

export { DEFAULT_LANGUAGE_PAIR, type LanguagePair };

export function readStoredLanguagePair(): LanguagePair | null {
  try {
    return parseLanguagePair(localStorage.getItem(LANGUAGE_PAIR_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function storeLanguagePair(pair: LanguagePair): void {
  try {
    localStorage.setItem(
      LANGUAGE_PAIR_STORAGE_KEY,
      serializeLanguagePair(pair),
    );
  } catch {
    // Storage may be unavailable (private mode); the default still works.
  }
}

/**
 * The stored pair when both codes are in the supported language list,
 * otherwise the default pair.
 */
export function defaultLanguagePair(
  supported: readonly { code: string }[],
): LanguagePair {
  return resolveLanguagePair(readStoredLanguagePair(), supported);
}
