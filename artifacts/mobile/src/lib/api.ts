import { QueryClient } from '@tanstack/react-query';
import {
  setAuthTokenGetter,
  setBaseUrl,
  setGuestTokenGetter,
  setGuestTokenSetter,
} from '@workspace/api-client-react';
import Constants from 'expo-constants';
import { getAuthToken, getGuestToken, setGuestToken } from './storage';

const DEFAULT_API_BASE_URL = 'https://flip-talk.donminzzi.kr';

export function resolveApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (fromEnv) return fromEnv;

  const extra = Constants.expoConfig?.extra as
    { apiBaseUrl?: unknown } | undefined;
  if (typeof extra?.apiBaseUrl === 'string' && extra.apiBaseUrl.trim()) {
    return extra.apiBaseUrl.trim();
  }

  return DEFAULT_API_BASE_URL;
}

export function configureApiClient(): string {
  const baseUrl = resolveApiBaseUrl();
  setBaseUrl(baseUrl);
  setAuthTokenGetter(getAuthToken);
  setGuestTokenGetter(getGuestToken);
  setGuestTokenSetter(setGuestToken);
  return baseUrl;
}

export function createMobileQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
      },
    },
  });
}
