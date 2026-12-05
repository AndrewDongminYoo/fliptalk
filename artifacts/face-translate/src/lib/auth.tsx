import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getAuthSession,
  getGetAuthSessionQueryKey,
  startAuthSession,
  getGetConversationQueryKey,
  useGetAuthSession,
  useDeleteAccount,
  useLogout,
  useLogoutAllDevices,
  type AuthSession,
} from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';
import { trackEvent } from '@/lib/analytics';
import {
  DEFAULT_LANGUAGE_PAIR,
  readStoredLanguagePair,
} from '@/lib/language-pair';

/**
 * Client-side identity lifecycle.
 *
 * The server is authoritative about who owns which conversation; this
 * provider only makes sure the screen never shows (or writes back) state that
 * belongs to a previous identity:
 * - Pages render only after the current identity is known, so automatic
 *   conversation creation always runs under the right owner.
 * - When the identity changes (sign-out, expiry, account switch, or a change
 *   made in another tab), in-flight queries are cancelled, the React Query
 *   cache and identity-scoped localStorage are cleared, and the page tree is
 *   remounted so drafts from the previous identity disappear.
 * - The first session lookup also asks for the remembered conversation. The
 *   server answers for exactly the identity it reports, and the client only
 *   keeps the answer when that identity is the one the conversation was
 *   remembered under, so a returning visitor's screen needs one round trip.
 * - With nothing remembered, the first lookup instead starts the visitor's
 *   first conversation in the same request. The server creates it under
 *   exactly the identity it reports, so a new visitor's screen also needs
 *   only one round trip.
 */

export const ACTIVE_CONVERSATION_KEY = 'maju.activeConversationId';
const IDENTITY_KEY = 'maju.identity';

type AuthContextValue = {
  session: AuthSession | null;
  /** `user:<id>` or `guest`. */
  identity: string;
  refresh: () => Promise<unknown>;
  signOut: () => Promise<void>;
  signingOut: boolean;
  /** Revokes every session of this account, on every device. */
  signOutEverywhere: () => Promise<void>;
  signingOutEverywhere: boolean;
  /** Permanently deletes the account and its conversations. */
  deleteAccount: () => Promise<void>;
  deletingAccount: boolean;
  /** True while `identity` is still the one this component was mounted under. */
  useIsCurrentIdentity: () => () => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

let currentIdentity: string | null = null;
// Sticky until the next identity change: several requests may race to learn
// about an expiry, and only the first session response reports `expired`.
let expiryObserved = false;
// Whether the latest first lookup (before any identity was applied) asked the
// server to start a conversation, so its `conversation` is a new one.
let firstLookupStarted = false;

function useIsCurrentIdentityImpl(): () => boolean {
  const mine = useRef(currentIdentity);
  return useCallback(() => mine.current === currentIdentity, []);
}

export function signInHref(returnTo: string): string {
  return `${import.meta.env.BASE_URL}api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Treats a 401 `session_expired` API response as an identity change signal. */
export function isSessionExpiredError(err: unknown): boolean {
  const e = err as { status?: number; data?: { code?: string } } | null;
  return e?.status === 401 && e.data?.code === 'session_expired';
}

/** Records that the server reported an expired session. */
export function noteSessionExpired(): void {
  expiryObserved = true;
}

function readRememberedConversationId(): number | null {
  try {
    const id = Number(localStorage.getItem(ACTIVE_CONVERSATION_KEY));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** The conversation screen is the app's root path. */
function isConversationScreen(): boolean {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return window.location.pathname.replace(/\/$/, '') === base;
}

function readStoredIdentity(): string | null {
  try {
    return localStorage.getItem(IDENTITY_KEY);
  } catch {
    return null;
  }
}

/**
 * The sign-in callback appends `?auth=signed_in` to the return path. Record the
 * completion once the session confirms a signed-in user, then strip the marker
 * so a refresh or shared link doesn't count it again.
 */
function useSignInCompletion(session: AuthSession | null): void {
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || !session) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('auth') !== 'signed_in') return;
    handled.current = true;
    if (session.user) {
      trackEvent('sign_in_completed', {
        has_guest_history: session.guestConversationCount > 0,
      });
    }
    url.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', url);
  }, [session]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useGetAuthSession(undefined, {
    query: {
      queryKey: getGetAuthSessionQueryKey(),
      // Until an identity has been applied, also fetch the remembered
      // conversation in the same request (see the identity effect below).
      queryFn: ({ signal }) => {
        const first = currentIdentity === null;
        const conversationId = first ? readRememberedConversationId() : null;
        // Nothing remembered: start the first conversation in this same
        // request, including this device's last pair. The server validates
        // it against supported languages and falls back to the default.
        // Only on the conversation screen: other pages (history, account)
        // must never create a conversation just by being opened.
        firstLookupStarted = first && isConversationScreen() && !conversationId;
        if (firstLookupStarted)
          return startAuthSession(
            readStoredLanguagePair() ?? { ...DEFAULT_LANGUAGE_PAIR },
            { signal },
          );
        return getAuthSession(conversationId ? { conversationId } : undefined, {
          signal,
        });
      },
      retry: 1,
      staleTime: 30_000,
    },
  });
  const logout = useLogout();
  const logoutAll = useLogoutAllDevices();
  const removeAccount = useDeleteAccount();
  const explicitSignOut = useRef(false);
  const session = q.data ?? null;
  // Unknown until the server says who we are. A failed lookup is NOT a guest:
  // the browser may still hold a valid account cookie, so pages that read or
  // write owned data must wait for an authoritative answer.
  const identity = session
    ? session.user
      ? `user:${session.user.id}`
      : 'guest'
    : null;
  if (session?.expired) expiryObserved = true;
  useSignInCompletion(session);
  const [applied, setApplied] = useState<string | null>(null);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (!identity || identity === applied) return;
    const prev = previous.current;
    previous.current = identity;
    currentIdentity = identity;
    if (prev !== null) {
      // Drop everything that belonged to the previous identity, except the
      // session query that told us about the change.
      const sessionKey = getGetAuthSessionQueryKey();
      const notSession = {
        predicate: (query: { queryKey: readonly unknown[] }) =>
          query.queryKey[0] !== sessionKey[0],
      };
      void qc.cancelQueries(notSession);
      qc.removeQueries(notSession);
      qc.getMutationCache().clear();
      if (prev.startsWith('user:') && !explicitSignOut.current) {
        toast({
          title: expiryObserved
            ? '로그인이 만료되었어요'
            : '계정 상태가 바뀌었어요',
          description:
            '이전 계정의 화면과 기록을 지웠어요. 다시 로그인하면 계정 기록을 볼 수 있어요.',
        });
      }
      explicitSignOut.current = false;
    }
    expiryObserved = false;
    // Identity-scoped browser state: a conversation id remembered under a
    // different identity must not be reused. Another tab may already have
    // performed this switch; then the stored identity already matches.
    try {
      const stored = readStoredIdentity();
      // Browsers from before accounts existed have no stored identity; their
      // remembered conversation was a guest one, so keep it for guests.
      const legacyGuest = stored === null && identity === 'guest';
      const keepRemembered = stored === identity || legacyGuest;
      if (stored !== identity) {
        if (!legacyGuest) localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
        localStorage.setItem(IDENTITY_KEY, identity);
      }
      // The first session answer may carry the remembered conversation. Use
      // it only when it was remembered under this same identity and is still
      // the remembered one; otherwise discard it and let the page start over.
      const remembered = session?.conversation;
      if (prev === null && remembered && firstLookupStarted) {
        // Started by this lookup under the identity just applied.
        localStorage.setItem(ACTIVE_CONVERSATION_KEY, String(remembered.id));
        qc.setQueryData(getGetConversationQueryKey(remembered.id), remembered);
        trackEvent('conversation_started', {
          trigger: 'auto',
          top_lang: remembered.topLang,
          bottom_lang: remembered.bottomLang,
        });
      } else if (
        prev === null &&
        remembered &&
        keepRemembered &&
        readRememberedConversationId() === remembered.id
      ) {
        qc.setQueryData(getGetConversationQueryKey(remembered.id), remembered);
      }
    } catch {
      // Storage may be unavailable (private mode); nothing to clear then.
    }
    setApplied(identity);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `session` is read once, when `identity` first arrives with it.
  }, [identity, applied, qc, toast]);

  // Another tab signed in or out. Cookies are shared, so our old identity is
  // no longer trustworthy: forget it (unmounting owned-data pages) and wait
  // for a fresh answer from the server.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === IDENTITY_KEY && e.newValue !== currentIdentity) {
        void qc.resetQueries({ queryKey: getGetAuthSessionQueryKey() });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [qc]);

  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: getGetAuthSessionQueryKey() }),
    [qc],
  );

  /**
   * Runs a server action that ends this browser's account session, then
   * becomes a guest right away so account state is purged (and other tabs
   * notified) even if the follow-up session request fails.
   */
  const endSession = useCallback(
    async (action: (csrfToken: string) => Promise<unknown>) => {
      const csrfToken = session?.csrfToken;
      explicitSignOut.current = true;
      try {
        if (csrfToken) await action(csrfToken);
      } catch (err) {
        explicitSignOut.current = false;
        await refresh();
        throw err;
      }
      qc.setQueryData<AuthSession>(getGetAuthSessionQueryKey(), {
        authenticated: false,
        googleConfigured: session?.googleConfigured ?? false,
        expired: false,
        user: null,
        csrfToken: null,
        guestConversationCount: 0,
      });
      void refresh().catch(() => undefined);
    },
    [session?.csrfToken, session?.googleConfigured, refresh, qc],
  );

  const signOut = useCallback(
    () =>
      endSession((csrfToken) => logout.mutateAsync({ data: { csrfToken } })),
    [endSession, logout],
  );
  const signOutEverywhere = useCallback(
    () =>
      endSession((csrfToken) => logoutAll.mutateAsync({ data: { csrfToken } })),
    [endSession, logoutAll],
  );
  const deleteAccount = useCallback(
    () =>
      endSession((csrfToken) =>
        removeAccount.mutateAsync({ data: { csrfToken, confirm: true } }),
      ),
    [endSession, removeAccount],
  );

  if (!identity && q.isError && !q.isFetching) {
    // A browser that never got a session answer has no history or account to
    // hold back, so it only hears that the app could not connect (#15).
    const firstVisit = readStoredIdentity() === null;
    return (
      <div
        role="alert"
        data-testid="alert-identity-unknown"
        className="h-[100dvh] grid place-items-center px-6 text-center"
      >
        <div>
          <p className="font-display text-lg font-bold">
            {firstVisit
              ? '연결하지 못했어요'
              : '로그인 상태를 확인하지 못했어요'}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            {firstVisit
              ? '인터넷 연결을 확인한 뒤 다시 시도해 주세요.'
              : '네트워크 연결을 확인한 뒤 다시 시도해 주세요. 확인되기 전에는 대화 기록을 보여 주지 않아요.'}
          </p>
          <button
            type="button"
            data-testid="button-identity-retry"
            onClick={() => void q.refetch()}
            className="mt-4 h-11 px-5 rounded-full bg-foreground text-background text-sm font-semibold"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  if (!identity || applied !== identity) {
    return (
      <div
        role="status"
        className="h-[100dvh] grid place-items-center font-display text-sm text-muted-foreground"
      >
        통역 자리를 준비하고 있어요
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        identity,
        refresh,
        signOut,
        signingOut: logout.isPending,
        signOutEverywhere,
        signingOutEverywhere: logoutAll.isPending,
        deleteAccount,
        deletingAccount: removeAccount.isPending,
        useIsCurrentIdentity: useIsCurrentIdentityImpl,
      }}
    >
      {/* Remount all pages per identity so no draft or local state survives a switch. */}
      <div key={identity} className="contents">
        {children}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
