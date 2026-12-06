export const LANGUAGE_PAIR_STORAGE_KEY = 'maju.languagePair';

export const DEFAULT_LANGUAGE_PAIR = {
  topLang: 'EN-US',
  bottomLang: 'KO',
} as const;

export type LanguagePair = { topLang: string; bottomLang: string };

export function parseLanguagePair(raw: string | null): LanguagePair | null {
  if (!raw) return null;
  try {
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
    // Malformed value: fall back to default.
  }
  return null;
}

export function serializeLanguagePair(pair: LanguagePair): string {
  return JSON.stringify({
    topLang: pair.topLang,
    bottomLang: pair.bottomLang,
  });
}

/**
 * Returns the stored pair when both codes are in the supported language list,
 * otherwise returns a fresh copy of DEFAULT_LANGUAGE_PAIR.
 */
export function resolveLanguagePair(
  stored: LanguagePair | null,
  supported: readonly { code: string }[],
): LanguagePair {
  const known = (code: string) => supported.some((l) => l.code === code);
  if (stored && known(stored.topLang) && known(stored.bottomLang)) {
    return stored;
  }
  return { ...DEFAULT_LANGUAGE_PAIR };
}
