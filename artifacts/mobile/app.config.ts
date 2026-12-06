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
    usesAppleSignIn: true,
  },
  android: {
    package: 'kr.donminzzi.fliptalk',
  },
  plugins: [
    'expo-apple-authentication',
    'expo-router',
    'expo-secure-store',
    ['expo-screen-orientation', { initialOrientation: 'PORTRAIT_UP' }],
    [
      'expo-speech-recognition',
      {
        microphonePermission:
          'Allow FlipTalk to use the microphone for voice translation.',
        speechRecognitionPermission:
          'Allow FlipTalk to recognize speech for translation.',
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL,
  },
};

export default config;
