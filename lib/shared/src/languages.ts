export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  speechLocale: string;
}

/**
 * Fallback catalog matching the 20 DeepL languages served by
 * GET /api/translation/languages so the UI renders before the first fetch.
 */
export const FALLBACK_LANGUAGES: readonly LanguageInfo[] = [
  { code: 'KO', name: 'Korean', nativeName: '한국어', speechLocale: 'ko-KR' },
  {
    code: 'EN-US',
    name: 'English (US)',
    nativeName: 'English (US)',
    speechLocale: 'en-US',
  },
  {
    code: 'EN-GB',
    name: 'English (UK)',
    nativeName: 'English (UK)',
    speechLocale: 'en-GB',
  },
  { code: 'JA', name: 'Japanese', nativeName: '日本語', speechLocale: 'ja-JP' },
  {
    code: 'ZH-HANS',
    name: 'Chinese (Simplified)',
    nativeName: '简体中文',
    speechLocale: 'zh-CN',
  },
  {
    code: 'ZH-HANT',
    name: 'Chinese (Traditional)',
    nativeName: '繁體中文',
    speechLocale: 'zh-TW',
  },
  { code: 'ES', name: 'Spanish', nativeName: 'Español', speechLocale: 'es-ES' },
  { code: 'FR', name: 'French', nativeName: 'Français', speechLocale: 'fr-FR' },
  { code: 'DE', name: 'German', nativeName: 'Deutsch', speechLocale: 'de-DE' },
  {
    code: 'IT',
    name: 'Italian',
    nativeName: 'Italiano',
    speechLocale: 'it-IT',
  },
  {
    code: 'PT-BR',
    name: 'Portuguese (Brazil)',
    nativeName: 'Português (Brasil)',
    speechLocale: 'pt-BR',
  },
  {
    code: 'PT-PT',
    name: 'Portuguese (Portugal)',
    nativeName: 'Português (Portugal)',
    speechLocale: 'pt-PT',
  },
  { code: 'RU', name: 'Russian', nativeName: 'Русский', speechLocale: 'ru-RU' },
  {
    code: 'ID',
    name: 'Indonesian',
    nativeName: 'Bahasa Indonesia',
    speechLocale: 'id-ID',
  },
  { code: 'TR', name: 'Turkish', nativeName: 'Türkçe', speechLocale: 'tr-TR' },
  {
    code: 'NL',
    name: 'Dutch',
    nativeName: 'Nederlands',
    speechLocale: 'nl-NL',
  },
  { code: 'PL', name: 'Polish', nativeName: 'Polski', speechLocale: 'pl-PL' },
  {
    code: 'UK',
    name: 'Ukrainian',
    nativeName: 'Українська',
    speechLocale: 'uk-UA',
  },
  { code: 'AR', name: 'Arabic', nativeName: 'العربية', speechLocale: 'ar-SA' },
  { code: 'SV', name: 'Swedish', nativeName: 'Svenska', speechLocale: 'sv-SE' },
];

export function findLanguageInfo(
  code: string,
  languages: readonly LanguageInfo[] = FALLBACK_LANGUAGES,
): LanguageInfo {
  return (
    languages.find((l) => l.code === code) ??
    FALLBACK_LANGUAGES.find((l) => l.code === code) ?? {
      code,
      name: code,
      nativeName: code,
      speechLocale: 'en-US',
    }
  );
}
