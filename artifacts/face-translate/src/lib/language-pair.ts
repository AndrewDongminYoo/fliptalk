/**
 * The last language pair used on this device, used as the default for the
 * next new conversation. Device-level (not identity-scoped): the people
 * holding the phone are the same regardless of who is signed in.
 */
const LANGUAGE_PAIR_KEY = 'maju.languagePair';

export const DEFAULT_LANGUAGE_PAIR = {
  topLang: 'EN-US',
  bottomLang: 'KO',
} as const;

export type LanguagePair = { topLang: string; bottomLang: string };

export function readStoredLanguagePair(): LanguagePair | null {
  try {
    const raw = localStorage.getItem(LANGUAGE_PAIR_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as LanguagePair).topLang === 'string' &&
      typeof (parsed as LanguagePair).bottomLang === 'string'
    ) {
      const { topLang, bottomLang } = parsed as LanguagePair;
      return { topLang, bottomLang };
    }
  } catch {
    // Unavailable storage or malformed value: fall back to the default.
  }
  return null;
}

export function storeLanguagePair(pair: LanguagePair): void {
  try {
    localStorage.setItem(
      LANGUAGE_PAIR_KEY,
      JSON.stringify({ topLang: pair.topLang, bottomLang: pair.bottomLang }),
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
  const stored = readStoredLanguagePair();
  const known = (code: string) => supported.some((l) => l.code === code);
  if (stored && known(stored.topLang) && known(stored.bottomLang))
    return stored;
  return { ...DEFAULT_LANGUAGE_PAIR };
}
