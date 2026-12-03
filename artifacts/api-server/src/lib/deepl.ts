export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  speechLocale: string;
}

/** DeepL target language codes supported in the conversation UI. */
export const LANGUAGES: LanguageInfo[] = [
  { code: "KO", name: "Korean", nativeName: "한국어", speechLocale: "ko-KR" },
  { code: "EN-US", name: "English (US)", nativeName: "English (US)", speechLocale: "en-US" },
  { code: "EN-GB", name: "English (UK)", nativeName: "English (UK)", speechLocale: "en-GB" },
  { code: "JA", name: "Japanese", nativeName: "日本語", speechLocale: "ja-JP" },
  { code: "ZH-HANS", name: "Chinese (Simplified)", nativeName: "简体中文", speechLocale: "zh-CN" },
  { code: "ZH-HANT", name: "Chinese (Traditional)", nativeName: "繁體中文", speechLocale: "zh-TW" },
  { code: "ES", name: "Spanish", nativeName: "Español", speechLocale: "es-ES" },
  { code: "FR", name: "French", nativeName: "Français", speechLocale: "fr-FR" },
  { code: "DE", name: "German", nativeName: "Deutsch", speechLocale: "de-DE" },
  { code: "IT", name: "Italian", nativeName: "Italiano", speechLocale: "it-IT" },
  { code: "PT-BR", name: "Portuguese (Brazil)", nativeName: "Português (Brasil)", speechLocale: "pt-BR" },
  { code: "PT-PT", name: "Portuguese (Portugal)", nativeName: "Português (Portugal)", speechLocale: "pt-PT" },
  { code: "RU", name: "Russian", nativeName: "Русский", speechLocale: "ru-RU" },
  { code: "ID", name: "Indonesian", nativeName: "Bahasa Indonesia", speechLocale: "id-ID" },
  { code: "TR", name: "Turkish", nativeName: "Türkçe", speechLocale: "tr-TR" },
  { code: "NL", name: "Dutch", nativeName: "Nederlands", speechLocale: "nl-NL" },
  { code: "PL", name: "Polish", nativeName: "Polski", speechLocale: "pl-PL" },
  { code: "UK", name: "Ukrainian", nativeName: "Українська", speechLocale: "uk-UA" },
  { code: "AR", name: "Arabic", nativeName: "العربية", speechLocale: "ar-SA" },
  { code: "SV", name: "Swedish", nativeName: "Svenska", speechLocale: "sv-SE" },
];

export class DeepLNotConfiguredError extends Error {}
export class DeepLRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function getKey(): string | null {
  const key = process.env["DEEPL_API_KEY"];
  return key && key.trim() ? key.trim() : null;
}

export function isConfigured(): boolean {
  return getKey() !== null;
}

function baseUrl(key: string): string {
  // Free-tier keys end with ":fx" and use a different host.
  return key.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
}

/** DeepL source languages have no regional variant (EN-US -> EN, ZH-HANS -> ZH). */
export function toSourceLang(code: string): string {
  return code.toUpperCase().split("-")[0]!;
}

async function deeplFetch(path: string, init: RequestInit): Promise<unknown> {
  const key = getKey();
  if (!key) throw new DeepLNotConfiguredError("DeepL API key is not configured");
  const res = await fetch(`${baseUrl(key)}${path}`, {
    ...init,
    headers: {
      Authorization: `DeepL-Auth-Key ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new DeepLRequestError(`DeepL request failed (${res.status}): ${body.slice(0, 200)}`, res.status);
  }
  return res.json();
}

export async function translate(text: string, sourceLang: string, targetLang: string) {
  const data = (await deeplFetch("/v2/translate", {
    method: "POST",
    body: JSON.stringify({
      text: [text],
      source_lang: toSourceLang(sourceLang),
      target_lang: targetLang.toUpperCase(),
    }),
  })) as { translations: { text: string; detected_source_language: string }[] };
  const t = data.translations[0];
  if (!t) throw new DeepLRequestError("DeepL returned no translation", 502);
  return { translatedText: t.text, detectedSourceLang: t.detected_source_language };
}

export async function usage(): Promise<{ characterCount: number; characterLimit: number } | null> {
  if (!isConfigured()) return null;
  const data = (await deeplFetch("/v2/usage", { method: "GET" })) as {
    character_count: number;
    character_limit: number;
  };
  return { characterCount: data.character_count, characterLimit: data.character_limit };
}
