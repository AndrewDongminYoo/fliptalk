export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  speechLocale: string;
}

/**
 * Language codes supported in the conversation UI. The codes are stored in
 * conversations and messages and served to the web and mobile clients, so they
 * keep their original DeepL-style form; `toAzureCode` maps them for requests.
 */
export const LANGUAGES: LanguageInfo[] = [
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

/** App codes whose Azure Translator code is not the lower-cased app code. */
const AZURE_CODES: Record<string, string> = {
  'EN-GB': 'en',
  'EN-US': 'en',
  'PT-BR': 'pt',
  'PT-PT': 'pt-pt',
  'ZH-HANS': 'zh-Hans',
  'ZH-HANT': 'zh-Hant',
};

/** Maps an app language code to the Azure Translator code for `from` and `to`. */
export function toAzureCode(code: string): string {
  const upper = code.toUpperCase();
  return AZURE_CODES[upper] ?? upper.toLowerCase();
}

/** Region-free form of an app code (EN-US -> EN, ZH-HANS -> ZH). */
function toBaseCode(code: string): string {
  return code.toUpperCase().split('-')[0]!;
}

export const DEFAULT_AZURE_ENDPOINT =
  'https://api.cognitive.microsofttranslator.com';

export type TranslatorMode = 'mock' | 'azure';

export interface ResolvedTranslatorConfig {
  mode: TranslatorMode;
  key: string | null;
  region: string | null;
  endpoint: string | null;
}

export class TranslatorNotConfiguredError extends Error {}
export class TranslatorConfigError extends TranslatorNotConfiguredError {}
export class TranslatorRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
/** Azure error 403001: the F0 free tier's monthly characters are used up. */
export class TranslatorQuotaError extends TranslatorRequestError {}

const VALID_MODES = new Set<string>(['mock', 'azure']);

export function resolveTranslatorConfig(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedTranslatorConfig {
  const rawMode = env['TRANSLATOR_MODE']?.trim().toLowerCase() || null;
  if (rawMode !== null && !VALID_MODES.has(rawMode)) {
    throw new TranslatorConfigError(
      'Invalid TRANSLATOR_MODE: expected "mock" or "azure"',
    );
  }

  const isProd = env['NODE_ENV']?.trim().toLowerCase() === 'production';
  if (rawMode === 'mock') {
    if (isProd) {
      throw new TranslatorConfigError(
        'TRANSLATOR_MODE=mock is not allowed in production',
      );
    }
    return { mode: 'mock', key: null, region: null, endpoint: null };
  }

  const key = env['AZURE_TRANSLATOR_KEY']?.trim() || null;
  if (!key) {
    throw new TranslatorNotConfiguredError(
      'Azure Translator key is not configured',
    );
  }
  const endpoint = (
    env['AZURE_TRANSLATOR_ENDPOINT']?.trim() || DEFAULT_AZURE_ENDPOINT
  ).replace(/\/+$/, '');
  if (!endpoint.startsWith('https://')) {
    throw new TranslatorConfigError(
      'AZURE_TRANSLATOR_ENDPOINT must be an https URL',
    );
  }
  return {
    mode: 'azure',
    key,
    region: env['AZURE_TRANSLATOR_REGION']?.trim() || null,
    endpoint,
  };
}

export function isConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    resolveTranslatorConfig(env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Fails fast on startup when TRANSLATOR_MODE or AZURE_TRANSLATOR_KEY is set to
 * an invalid combination (such as mock mode in production). Allows starting
 * unconfigured when neither variable is provided.
 */
export function assertValidTranslatorStartupConfig(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const hasMode = Boolean(env['TRANSLATOR_MODE']?.trim());
  const hasKey = Boolean(env['AZURE_TRANSLATOR_KEY']?.trim());
  if (!hasMode && !hasKey) return;
  resolveTranslatorConfig(env);
}

type AzureTranslateResponse = {
  translations?: { text?: string; to?: string }[];
}[];

type AzureErrorBody = { error?: { code?: number } } | null;

async function azureTranslate(
  config: ResolvedTranslatorConfig,
  text: string,
  from: string,
  to: string,
): Promise<string> {
  if (!config.key || !config.endpoint) {
    throw new TranslatorNotConfiguredError(
      'Azure Translator key is not configured',
    );
  }
  // NMT text translation only: the newer LLM options come with
  // abuse-monitoring storage terms.
  const url = new URL(`${config.endpoint}/translate`);
  url.searchParams.set('api-version', '3.0');
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);
  let data: unknown;
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Ocp-Apim-Subscription-Key': config.key,
        ...(config.region
          ? { 'Ocp-Apim-Subscription-Region': config.region }
          : {}),
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify([{ Text: text }]),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AzureErrorBody;
      if (body?.error?.code === 403001) {
        throw new TranslatorQuotaError(
          'Azure Translator free quota is used up',
          503,
        );
      }
      throw new TranslatorRequestError(
        'Azure Translator request failed',
        res.status,
      );
    }
    data = await res.json();
  } catch (err) {
    if (err instanceof TranslatorRequestError) throw err;
    // Transport, timeout and malformed response errors are provider failures,
    // not evidence that the visitor's connection is offline.
    throw new TranslatorRequestError(
      'Azure Translator request could not complete',
      502,
    );
  }
  const translated = (data as AzureTranslateResponse | null)?.[0]
    ?.translations?.[0]?.text;
  if (typeof translated !== 'string' || !translated.trim()) {
    throw new TranslatorRequestError(
      'Azure Translator returned no translation',
      502,
    );
  }
  return translated;
}

export async function translate(
  text: string,
  sourceLang: string,
  targetLang: string,
) {
  const config = resolveTranslatorConfig();
  // The source language is always given, so the provider detects nothing;
  // report the region-free source code as before.
  const detectedSourceLang = toBaseCode(sourceLang);
  if (config.mode === 'mock') {
    return {
      translatedText: `[${targetLang.toUpperCase()}] ${text}`,
      detectedSourceLang,
    };
  }
  const translatedText = await azureTranslate(
    config,
    text,
    toAzureCode(sourceLang),
    toAzureCode(targetLang),
  );
  return { translatedText, detectedSourceLang };
}
