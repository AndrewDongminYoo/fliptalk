import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CONVERSATION_MODE_STORAGE_KEY,
  LANGUAGE_PAIR_STORAGE_KEY,
  parseConversationMode,
  parseLanguagePair,
  serializeLanguagePair,
  type ConversationMode,
  type LanguagePair,
} from '@workspace/shared';
import * as SecureStore from 'expo-secure-store';

const AUTH_TOKEN_KEY = 'fliptalk.authToken';
const GUEST_TOKEN_KEY = 'fliptalk.guestToken';
const CONVERSATION_ID_KEY = 'maju.conversationId';
const ONBOARDING_SEEN_KEY = 'maju.onboardingSeen';

let cachedAuthToken: string | null = null;
let cachedGuestToken: string | null = null;
let tokensHydrated = false;

export async function hydrateSecureTokens(): Promise<{
  authToken: string | null;
  guestToken: string | null;
}> {
  if (!tokensHydrated) {
    try {
      const [authToken, guestToken] = await Promise.all([
        SecureStore.getItemAsync(AUTH_TOKEN_KEY),
        SecureStore.getItemAsync(GUEST_TOKEN_KEY),
      ]);
      cachedAuthToken = authToken || null;
      cachedGuestToken = guestToken || null;
    } catch {
      cachedAuthToken = null;
      cachedGuestToken = null;
    }
    tokensHydrated = true;
  }
  return { authToken: cachedAuthToken, guestToken: cachedGuestToken };
}

export async function getAuthToken(): Promise<string | null> {
  if (!tokensHydrated) await hydrateSecureTokens();
  return cachedAuthToken;
}

export async function setAuthToken(token: string | null): Promise<void> {
  cachedAuthToken = token;
  tokensHydrated = true;
  try {
    if (token) {
      await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
    }
  } catch {
    // Keep in-memory token if Keychain/Keystore write fails in restricted env.
  }
}

export async function getGuestToken(): Promise<string | null> {
  if (!tokensHydrated) await hydrateSecureTokens();
  return cachedGuestToken;
}

export async function setGuestToken(token: string | null): Promise<void> {
  cachedGuestToken = token;
  tokensHydrated = true;
  try {
    if (token) {
      await SecureStore.setItemAsync(GUEST_TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(GUEST_TOKEN_KEY);
    }
  } catch {
    // Keep in-memory guest token if secure storage write fails.
  }
}

export async function readRememberedConversationId(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(CONVERSATION_ID_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function storeRememberedConversationId(
  id: number | null,
): Promise<void> {
  try {
    if (id === null) {
      await AsyncStorage.removeItem(CONVERSATION_ID_KEY);
    } else {
      await AsyncStorage.setItem(CONVERSATION_ID_KEY, String(id));
    }
  } catch {
    // Ignore storage errors; active state remains in memory.
  }
}

export async function readStoredLanguagePair(): Promise<LanguagePair | null> {
  try {
    return parseLanguagePair(
      await AsyncStorage.getItem(LANGUAGE_PAIR_STORAGE_KEY),
    );
  } catch {
    return null;
  }
}

export async function storeLanguagePair(pair: LanguagePair): Promise<void> {
  try {
    await AsyncStorage.setItem(
      LANGUAGE_PAIR_STORAGE_KEY,
      serializeLanguagePair(pair),
    );
  } catch {
    // Ignore storage errors.
  }
}

export async function readConversationMode(): Promise<ConversationMode> {
  try {
    return parseConversationMode(
      await AsyncStorage.getItem(CONVERSATION_MODE_STORAGE_KEY),
    );
  } catch {
    return 'split';
  }
}

export async function storeConversationMode(
  mode: ConversationMode,
): Promise<void> {
  try {
    await AsyncStorage.setItem(CONVERSATION_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors; active mode remains in memory.
  }
}

export async function readOnboardingSeen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ONBOARDING_SEEN_KEY)) === '1';
  } catch {
    return true;
  }
}

export async function markOnboardingSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(ONBOARDING_SEEN_KEY, '1');
  } catch {
    // Ignore storage errors.
  }
}
