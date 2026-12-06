import { useQueryClient } from '@tanstack/react-query';
import {
  deleteAccount,
  exchangeMobileAuthCode,
  getListConversationsQueryKey,
  logout,
  logoutAllDevices,
  signInWithAppleMobile,
  useGetAuthSession,
  useImportGuestHistory,
  type AuthUser,
} from '@workspace/api-client-react';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';
import { resolveApiBaseUrl } from './api';
import {
  hydrateSecureTokens,
  setAuthToken,
  storeRememberedConversationId,
} from './storage';

const MOBILE_REDIRECT_URI = 'fliptalk://auth/callback';

function bytesToBase64Url(bytes: Uint8Array): string {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++] ?? 0;
    const has1 = i < bytes.length;
    const b1 = has1 ? (bytes[i++] ?? 0) : 0;
    const has2 = i < bytes.length;
    const b2 = has2 ? (bytes[i++] ?? 0) : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(triplet >> 18) & 0x3f];
    out += chars[(triplet >> 12) & 0x3f];
    if (has1) out += chars[(triplet >> 6) & 0x3f];
    if (has2) out += chars[triplet & 0x3f];
  }
  return out;
}

async function randomBase64Url(byteLength = 32): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(byteLength);
  return bytesToBase64Url(bytes);
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    value,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
}

export type AuthContextValue = Readonly<{
  hydrated: boolean;
  sessionReady: boolean;
  sessionFailed: boolean;
  loading: boolean;
  user: AuthUser | null;
  googleConfigured: boolean;
  appleAvailable: boolean;
  hasGuestHistoryToImport: boolean;
  sessionExpiredNotice: boolean;
  identityVersion: number;
  authError: string | null;
  busy: boolean;
  clearAuthError: () => void;
  dismissSessionExpired: () => void;
  handleSessionExpired: () => Promise<void>;
  signInWithGoogle: () => Promise<boolean>;
  signInWithApple: () => Promise<boolean>;
  signOut: () => Promise<void>;
  signOutAllDevices: () => Promise<number>;
  deleteMyAccount: () => Promise<void>;
  importGuestConversations: () => Promise<number>;
  refreshSession: () => Promise<void>;
}>;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [hydrated, setHydrated] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [identityVersion, setIdentityVersion] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void hydrateSecureTokens().finally(() => {
      if (active) setHydrated(true);
    });
    if (Platform.OS === 'ios') {
      void AppleAuthentication.isAvailableAsync()
        .then((ok) => {
          if (active) setAppleAvailable(ok);
        })
        .catch(() => {
          if (active) setAppleAvailable(false);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const sessionQuery = useGetAuthSession(undefined, {
    query: {
      enabled: hydrated,
      staleTime: 30_000,
    },
  });

  const importMutation = useImportGuestHistory();

  const resetIdentityState = useCallback(async () => {
    await storeRememberedConversationId(null);
    queryClient.clear();
    setIdentityVersion((v) => v + 1);
  }, [queryClient]);

  const handleSessionExpired = useCallback(async () => {
    await setAuthToken(null);
    setSessionExpiredNotice(true);
    await resetIdentityState();
  }, [resetIdentityState]);

  useEffect(() => {
    if (!sessionQuery.data) return;
    if (sessionQuery.data.expired) {
      void handleSessionExpired();
      return;
    }
    const nextIdentity = sessionQuery.data.user
      ? `user:${sessionQuery.data.user.id}`
      : 'guest';
    if (
      lastIdentityRef.current !== null &&
      lastIdentityRef.current !== nextIdentity
    ) {
      void resetIdentityState();
    }
    lastIdentityRef.current = nextIdentity;
  }, [sessionQuery.data, handleSessionExpired, resetIdentityState]);

  const refreshSession = useCallback(async () => {
    await sessionQuery.refetch();
  }, [sessionQuery]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    setAuthError(null);
    try {
      const codeVerifier = await randomBase64Url(32);
      const codeChallenge = await sha256Base64Url(codeVerifier);
      const apiBase = resolveApiBaseUrl().replace(/\/+$/, '');
      const startUrl =
        `${apiBase}/api/auth/google/start` +
        `?client=mobile` +
        `&redirect_uri=${encodeURIComponent(MOBILE_REDIRECT_URI)}` +
        `&code_challenge=${encodeURIComponent(codeChallenge)}`;

      const result = await WebBrowser.openAuthSessionAsync(
        startUrl,
        MOBILE_REDIRECT_URI,
      );
      if (result.type !== 'success' || !result.url) {
        return false;
      }

      const returned = new URL(result.url);
      const errCode = returned.searchParams.get('auth_error');
      if (errCode) {
        setAuthError(
          errCode === 'cancelled'
            ? null
            : 'Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.',
        );
        return false;
      }

      const code = returned.searchParams.get('code');
      if (!code) {
        setAuthError('인증 코드를 받지 못했어요. 다시 시도해 주세요.');
        return false;
      }

      const exchanged = await exchangeMobileAuthCode({ code, codeVerifier });
      await setAuthToken(exchanged.token);
      setSessionExpiredNotice(false);
      await resetIdentityState();
      await sessionQuery.refetch();
      return true;
    } catch {
      setAuthError('Google 로그인 중 문제가 생겼어요. 다시 시도해 주세요.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [resetIdentityState, sessionQuery]);

  const signInWithApple = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    setAuthError(null);
    try {
      const rawNonce = await randomBase64Url(32);
      const hashedNonce = await sha256Hex(rawNonce);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });

      if (!credential.identityToken) {
        setAuthError('Apple 인증 토큰을 받지 못했어요. 다시 시도해 주세요.');
        return false;
      }

      const fullNameParts = [
        credential.fullName?.givenName,
        credential.fullName?.familyName,
      ].filter((p): p is string => Boolean(p && p.trim()));
      const fullName = fullNameParts.length
        ? fullNameParts.join(' ')
        : undefined;

      const signed = await signInWithAppleMobile({
        identityToken: credential.identityToken,
        nonce: rawNonce,
        ...(fullName ? { fullName } : {}),
      });
      await setAuthToken(signed.token);
      setSessionExpiredNotice(false);
      await resetIdentityState();
      await sessionQuery.refetch();
      return true;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'ERR_REQUEST_CANCELED') {
        return false;
      }
      setAuthError('Apple 로그인 중 문제가 생겼어요. 다시 시도해 주세요.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [resetIdentityState, sessionQuery]);

  const signOut = useCallback(async () => {
    setBusy(true);
    setAuthError(null);
    try {
      await logout({});
    } catch {
      // Clear local credentials even if the session was already revoked.
    } finally {
      await setAuthToken(null);
      setSessionExpiredNotice(false);
      await resetIdentityState();
      await sessionQuery.refetch();
      setBusy(false);
    }
  }, [resetIdentityState, sessionQuery]);

  const signOutAllDevices = useCallback(async (): Promise<number> => {
    setBusy(true);
    setAuthError(null);
    try {
      const result = await logoutAllDevices({});
      await setAuthToken(null);
      setSessionExpiredNotice(false);
      await resetIdentityState();
      await sessionQuery.refetch();
      return result.revoked;
    } finally {
      setBusy(false);
    }
  }, [resetIdentityState, sessionQuery]);

  const deleteMyAccount = useCallback(async () => {
    setBusy(true);
    setAuthError(null);
    try {
      await deleteAccount({ confirm: true });
      await setAuthToken(null);
      setSessionExpiredNotice(false);
      await resetIdentityState();
      await sessionQuery.refetch();
    } finally {
      setBusy(false);
    }
  }, [resetIdentityState, sessionQuery]);

  const importGuestConversations = useCallback(async (): Promise<number> => {
    setBusy(true);
    setAuthError(null);
    try {
      const res = await importMutation.mutateAsync({ data: { consent: true } });
      await queryClient.invalidateQueries({
        queryKey: getListConversationsQueryKey(),
      });
      await sessionQuery.refetch();
      return res.imported;
    } finally {
      setBusy(false);
    }
  }, [importMutation, queryClient, sessionQuery]);

  const value = useMemo<AuthContextValue>(
    () => ({
      hydrated,
      sessionReady: hydrated && sessionQuery.isSuccess,
      sessionFailed: hydrated && sessionQuery.isError,
      loading: !hydrated || sessionQuery.isLoading,
      user: sessionQuery.data?.user ?? null,
      googleConfigured: sessionQuery.data?.googleConfigured ?? false,
      appleAvailable,
      hasGuestHistoryToImport:
        (sessionQuery.data?.guestConversationCount ?? 0) > 0,
      sessionExpiredNotice,
      identityVersion,
      authError,
      busy,
      clearAuthError: () => setAuthError(null),
      dismissSessionExpired: () => setSessionExpiredNotice(false),
      handleSessionExpired,
      signInWithGoogle,
      signInWithApple,
      signOut,
      signOutAllDevices,
      deleteMyAccount,
      importGuestConversations,
      refreshSession,
    }),
    [
      hydrated,
      sessionQuery.isSuccess,
      sessionQuery.isError,
      sessionQuery.isLoading,
      sessionQuery.data,
      appleAvailable,
      sessionExpiredNotice,
      identityVersion,
      authError,
      busy,
      handleSessionExpired,
      signInWithGoogle,
      signInWithApple,
      signOut,
      signOutAllDevices,
      deleteMyAccount,
      importGuestConversations,
      refreshSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
