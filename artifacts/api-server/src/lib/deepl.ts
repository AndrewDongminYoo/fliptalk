export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  speechLocale: string;
}

/** DeepL target language codes supported in the conversation UI. */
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

export type DeepLTier = 'mock' | 'free' | 'pro';

export interface ResolvedDeepLConfig {
  tier: DeepLTier;
  key: string | null;
  baseUrl: string | null;
}

export class DeepLNotConfiguredError extends Error {}
export class DeepLConfigError extends DeepLNotConfiguredError {}
export class DeepLRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const VALID_TIERS = new Set<string>(['mock', 'free', 'pro']);

export function resolveDeepLConfig(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedDeepLConfig {
  const rawTier = env['DEEPL_TIER']?.trim().toLowerCase() || null;
  if (rawTier !== null && !VALID_TIERS.has(rawTier)) {
    throw new DeepLConfigError(
      'Invalid DEEPL_TIER: expected "mock", "free", or "pro"',
    );
  }

  const isProd = env['NODE_ENV']?.trim().toLowerCase() === 'production';
  const allowFreeInProd =
    env['DEEPL_ALLOW_FREE_IN_PROD']?.trim().toLowerCase() === 'true';
  const key = env['DEEPL_API_KEY']?.trim() || null;
  const isFreeKey = key ? key.endsWith(':fx') : false;

  if (rawTier === 'mock') {
    if (isProd) {
      throw new DeepLConfigError(
        'DEEPL_TIER=mock is not allowed in production',
      );
    }
    return { tier: 'mock', key: null, baseUrl: null };
  }

  if (!key) {
    throw new DeepLNotConfiguredError('DeepL API key is not configured');
  }

  const tier: 'free' | 'pro' =
    (rawTier as 'free' | 'pro' | null) ?? (isFreeKey ? 'free' : 'pro');

  if (tier === 'free' && !isFreeKey) {
    throw new DeepLConfigError(
      'DEEPL_TIER=free requires a DeepL Free API key ending with ":fx"',
    );
  }

  if (tier === 'pro' && isFreeKey) {
    throw new DeepLConfigError(
      'DEEPL_TIER=pro cannot use a DeepL Free API key ending with ":fx"',
    );
  }

  if (tier === 'free' && isProd && !allowFreeInProd) {
    throw new DeepLConfigError(
      'DeepL Free API keys are blocked in production; configure DEEPL_TIER=pro with a Pro key or set DEEPL_ALLOW_FREE_IN_PROD=true',
    );
  }

  return {
    tier,
    key,
    baseUrl:
      tier === 'free' ? 'https://api-free.deepl.com' : 'https://api.deepl.com',
  };
}

export function isConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    resolveDeepLConfig(env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Fails fast on startup when DEEPL_TIER or DEEPL_API_KEY is explicitly set to
 * an invalid combination (such as a Free key in production without opt-in).
 * Allows starting unconfigured when neither variable is provided.
 */
export function assertValidDeepLStartupConfig(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const hasTier = Boolean(env['DEEPL_TIER']?.trim());
  const hasKey = Boolean(env['DEEPL_API_KEY']?.trim());
  if (!hasTier && !hasKey) return;
  resolveDeepLConfig(env);
}

/** DeepL source languages have no regional variant (EN-US -> EN, ZH-HANS -> ZH). */
function toSourceLang(code: string): string {
  return code.toUpperCase().split('-')[0]!;
}

async function deeplFetch(
  config: ResolvedDeepLConfig,
  path: string,
  init: RequestInit,
): Promise<unknown> {
  if (!config.key || !config.baseUrl) {
    throw new DeepLNotConfiguredError('DeepL API key is not configured');
  }
  try {
    const res = await fetch(`${config.baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `DeepL-Auth-Key ${config.key}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new DeepLRequestError('DeepL request failed', res.status);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof DeepLRequestError) throw err;
    // Transport, timeout and malformed response errors are provider failures,
    // not evidence that the visitor's connection is offline.
    throw new DeepLRequestError('DeepL request could not complete', 502);
  }
}

export async function translate(
  text: string,
  sourceLang: string,
  targetLang: string,
) {
  const config = resolveDeepLConfig();
  if (config.tier === 'mock') {
    const normalizedTarget = targetLang.toUpperCase();
    return {
      translatedText: `[${normalizedTarget}] ${text}`,
      detectedSourceLang: toSourceLang(sourceLang),
    };
  }
  const data = (await deeplFetch(config, '/v2/translate', {
    method: 'POST',
    body: JSON.stringify({
      text: [text],
      source_lang: toSourceLang(sourceLang),
      target_lang: targetLang.toUpperCase(),
    }),
  })) as {
    translations?: { text?: string; detected_source_language?: string }[];
  } | null;
  const t = data?.translations?.[0];
  if (!t || typeof t.text !== 'string' || !t.text.trim())
    throw new DeepLRequestError('DeepL returned no translation', 502);
  return {
    translatedText: t.text,
    detectedSourceLang: t.detected_source_language,
  };
}
