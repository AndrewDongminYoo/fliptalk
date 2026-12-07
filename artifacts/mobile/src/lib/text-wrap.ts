import type { TextProps } from 'react-native';

/**
 * Returns platform-native CJK line-breaking props:
 * - Korean (`KO`): `hangul-word` on iOS to preserve word boundaries (`keep-all` equivalent).
 * - Other CJK / Latin locales: `standard` on iOS + `highQuality` on Android.
 */
export function cjkTextProps(
  lang?: string,
): Pick<TextProps, 'lineBreakStrategyIOS' | 'textBreakStrategy'> {
  const isKo = !lang || lang.toUpperCase().startsWith('KO');
  return {
    lineBreakStrategyIOS: isKo ? 'hangul-word' : 'standard',
    textBreakStrategy: 'highQuality',
  };
}
