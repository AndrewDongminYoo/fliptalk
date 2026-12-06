import type { ExpoConfig } from 'expo/config';

const DEFAULT_API_BASE_URL = 'https://flip-talk.donminzzi.kr';

const config: ExpoConfig = {
  name: 'FlipTalk',
  slug: 'fliptalk',
  version: '0.1.0',
  scheme: 'fliptalk',
  orientation: 'default',
  ios: {
    bundleIdentifier: 'kr.donminzzi.fliptalk',
    requireFullScreen: true,
    supportsTablet: true,
  },
  android: {
    package: 'kr.donminzzi.fliptalk',
  },
  plugins: [
    'expo-router',
    ['expo-screen-orientation', { initialOrientation: 'PORTRAIT_UP' }],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL,
  },
};

export default config;
