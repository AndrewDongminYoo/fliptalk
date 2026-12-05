import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  History,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import {
  getGetAuthSessionQueryKey,
  useImportGuestHistory,
} from '@workspace/api-client-react';
import { signInHref, useAuth } from '@/lib/auth';
import { useToast } from '@/hooks/use-toast';
import { trackEvent } from '@/lib/analytics';
import { SignedInDevices } from '@/components/signed-in-devices';

const AUTH_ERRORS: Record<string, string> = {
  cancelled:
    'Google 로그인이 취소되었어요. 로그인하지 않아도 번역과 이 브라우저의 기록은 그대로 쓸 수 있어요.',
  unconfigured:
    'Google 로그인이 아직 준비되지 않았어요. 로그인하지 않아도 번역과 이 브라우저의 기록은 그대로 쓸 수 있어요.',
  provider:
    'Google에 연결하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
  invalid:
    '로그인 요청이 만료되었거나 확인할 수 없어요. 처음부터 다시 시도해 주세요.',
  rate_limited: '로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.',
};

const DELETE_PHRASE = '계정 삭제';

/**
 * Reads `?auth_error=` once, records the outcome, then removes it so a
 * refresh doesn't repeat it.
 */
function useAuthErrorFromUrl(): [string | null, () => void] {
  const [code, setCode] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('auth_error'),
  );
  const tracked = useRef(false);
  useEffect(() => {
    if (!code) return;
    if (!tracked.current) {
      tracked.current = true;
      if (code === 'cancelled') trackEvent('sign_in_cancelled');
      else
        trackEvent('sign_in_failed', {
          // Only known codes; never echo arbitrary URL content.
          error: code in AUTH_ERRORS ? code : 'unknown',
        });
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('auth_error');
    window.history.replaceState(window.history.state, '', url);
  }, [code]);
  return [code, () => setCode(null)];
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" className="size-4">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"
      />
    </svg>
  );
}

export default function AccountPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const {
    session,
    refresh,
    signOut,
    signingOut,
    signOutEverywhere,
    signingOutEverywhere,
    deleteAccount,
    deletingAccount,
  } = useAuth();
  const [authError, dismissError] = useAuthErrorFromUrl();
  const [consent, setConsent] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const importMutation = useImportGuestHistory();
  const consentId = useId();
  const importDescId = useId();
  const [confirmEverywhere, setConfirmEverywhere] = useState(false);
  const [everywhereError, setEverywhereError] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleteError, setDeleteError] = useState(false);
  const deleteInputId = useId();
  const deleteDescId = useId();

  const user = session?.user ?? null;
  const guestCount = session?.guestConversationCount ?? 0;
  const configured = session?.googleConfigured ?? false;

  const runImport = () => {
    if (!session?.csrfToken || !consent) return;
    importMutation.mutate(
      { data: { csrfToken: session.csrfToken, consent: true } },
      {
        onSuccess: (r) => {
          trackEvent('guest_history_imported', { count: r.imported });
          toast({
            title:
              r.imported > 0
                ? `대화 ${r.imported}개를 계정으로 가져왔어요`
                : '가져올 게스트 대화가 없어요',
          });
          setConsent(false);
          // Account lists now include the imported rows.
          void qc.invalidateQueries({
            predicate: (q) => q.queryKey[0] !== getGetAuthSessionQueryKey()[0],
          });
          void refresh();
        },
        // e.g. the session changed in another tab: re-check who we are.
        onError: () => void refresh(),
      },
    );
  };

  const doSignOut = async () => {
    setSignOutError(false);
    try {
      await signOut();
      trackEvent('signed_out');
    } catch {
      setSignOutError(true);
    }
  };

  const doSignOutEverywhere = async () => {
    setEverywhereError(false);
    try {
      await signOutEverywhere();
      trackEvent('signed_out_everywhere');
      toast({ title: '모든 기기에서 로그아웃했어요' });
    } catch {
      setEverywhereError(true);
    }
  };

  const doDeleteAccount = async () => {
    if (deleteText.trim() !== DELETE_PHRASE) return;
    setDeleteError(false);
    try {
      await deleteAccount();
      trackEvent('account_deleted');
      toast({
        title: '계정을 삭제했어요',
        description: '계정과 계정에 저장된 대화 기록을 모두 지웠어요.',
      });
    } catch {
      setDeleteError(true);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background">
      <main className="max-w-2xl mx-auto px-5 py-8">
        <Link
          href="/"
          data-testid="link-back"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ArrowLeft className="size-4" />
          통역으로 돌아가기
        </Link>
        <h1 className="font-display text-4xl font-bold tracking-tight mt-6">
          계정
        </h1>

        {authError && (
          <div
            role="alert"
            data-testid="alert-auth-error"
            className="mt-6 flex gap-3 items-start rounded-2xl p-4 bg-[hsl(45_80%_92%)] text-[hsl(35_50%_22%)]"
          >
            <AlertCircle className="size-5 shrink-0 mt-0.5" aria-hidden />
            <div className="flex-1">
              <p>{AUTH_ERRORS[authError] ?? AUTH_ERRORS['invalid']}</p>
              <button
                type="button"
                onClick={dismissError}
                className="mt-2 text-sm underline min-h-11"
              >
                알림 닫기
              </button>
            </div>
          </div>
        )}

        {user ? (
          <section
            aria-labelledby="account-status"
            className="mt-6 rounded-2xl bg-card p-5 shadow-[0_1px_2px_hsl(215_25%_15%/0.05)]"
          >
            <h2 id="account-status" className="sr-only">
              로그인 상태
            </h2>
            <div className="flex items-center gap-4">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="size-12 rounded-full"
                />
              ) : (
                <span className="size-12 rounded-full grid place-items-center bg-[hsl(var(--top-soft))]">
                  <UserRound className="size-6" aria-hidden />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p
                  data-testid="text-account-name"
                  className="font-display text-xl font-bold truncate"
                >
                  {user.name ?? 'Google 계정'}
                </p>
                <p className="text-sm text-muted-foreground truncate">
                  {user.email ?? '이메일 비공개'} · Google로 로그인됨
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              새 대화는 이 계정에 저장되고, 같은 계정으로 로그인한 다른
              기기에서도 볼 수 있어요.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-full bg-muted text-sm font-medium"
              >
                <History className="size-4" aria-hidden />
                계정 기록 보기
              </Link>
              <button
                type="button"
                data-testid="button-sign-out"
                onClick={() => void doSignOut()}
                disabled={signingOut}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-full border text-sm font-medium disabled:opacity-60"
              >
                <LogOut className="size-4" aria-hidden />
                {signingOut ? '로그아웃 중...' : '로그아웃'}
              </button>
            </div>
            {signOutError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                로그아웃하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.
              </p>
            )}
          </section>
        ) : (
          <section
            aria-labelledby="guest-status"
            className="mt-6 rounded-2xl bg-card p-5 shadow-[0_1px_2px_hsl(215_25%_15%/0.05)]"
          >
            <h2
              id="guest-status"
              data-testid="text-guest-status"
              className="font-display text-xl font-bold"
            >
              게스트로 사용 중
            </h2>
            <p className="mt-2 text-muted-foreground">
              로그인하지 않아도 번역할 수 있고, 대화 기록은 이 브라우저에만
              저장돼요. Google로 로그인하면 다른 기기에서도 내 기록을 볼 수
              있어요.
            </p>
            {configured ? (
              <a
                href={signInHref('/account')}
                data-testid="link-google-sign-in"
                onClick={() => trackEvent('sign_in_started')}
                className="mt-4 inline-flex items-center gap-2 h-12 px-5 rounded-full border bg-background text-sm font-semibold"
              >
                <GoogleMark />
                Google로 계속하기
              </a>
            ) : (
              <p
                data-testid="text-google-unconfigured"
                className="mt-4 text-sm text-muted-foreground"
              >
                Google 로그인은 아직 준비 중이에요.
              </p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              이름, 이메일, 프로필 사진만 확인하며 Google 드라이브나 Gmail에는
              접근하지 않아요.{' '}
              <a
                href="/privacy"
                data-testid="link-privacy"
                className="underline underline-offset-2"
              >
                개인정보처리방침
              </a>{' '}
              ·{' '}
              <a
                href="/terms"
                data-testid="link-terms"
                className="underline underline-offset-2"
              >
                이용약관
              </a>
            </p>
          </section>
        )}

        {user && guestCount > 0 && (
          <section
            aria-labelledby="import-title"
            data-testid="section-import"
            className="mt-6 rounded-2xl border p-5"
          >
            <h2
              id="import-title"
              className="font-display text-xl font-bold flex items-center gap-2"
            >
              <ShieldCheck className="size-5" aria-hidden />이 브라우저의 게스트
              대화 {guestCount}개
            </h2>
            <div id={importDescId} className="mt-2 space-y-2 text-sm">
              <p>
                로그인 전에 이 브라우저에서 나눈 대화를 계정으로 옮길 수 있어요.
                직접 선택하기 전에는 아무것도 옮기지 않아요.
              </p>
              <p>
                이 기기를 다른 사람과 함께 쓴다면 게스트 기록에 다른 사람의
                대화가 섞여 있을 수 있어요. 옮긴 대화는 이 Google 계정에서만
                보이고, 로그아웃한 뒤 이 브라우저의 게스트 기록에서는 사라져요.
              </p>
            </div>
            <div className="mt-4 flex items-start gap-3">
              <input
                id={consentId}
                type="checkbox"
                data-testid="checkbox-import-consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                aria-describedby={importDescId}
                className="mt-1 size-5 accent-[hsl(var(--bottom))]"
              />
              <label htmlFor={consentId} className="text-sm">
                이 대화들이 내 대화이며, 이 계정으로 옮기는 데 동의해요.
              </label>
            </div>
            <button
              type="button"
              data-testid="button-import"
              disabled={!consent || importMutation.isPending}
              onClick={runImport}
              className="mt-4 h-11 px-5 rounded-full bg-foreground text-background text-sm font-semibold disabled:opacity-50"
            >
              {importMutation.isPending
                ? '가져오는 중...'
                : '계정으로 가져오기'}
            </button>
            {importMutation.isError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                가져오지 못했어요. 잠시 후 다시 시도해 주세요. 다시 시도해도
                대화가 중복되지 않아요.
              </p>
            )}
          </section>
        )}

        {user && (
          <section
            aria-labelledby="security-title"
            data-testid="section-security"
            className="mt-6 rounded-2xl border p-5"
          >
            <h2
              id="security-title"
              className="font-display text-xl font-bold flex items-center gap-2"
            >
              <MonitorSmartphone className="size-5" aria-hidden />
              로그인된 기기
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              이 계정으로 로그인된 기기예요. 휴대폰을 잃어버렸거나 다른 사람의
              기기에서 로그인했다면 그 기기만 골라 로그아웃할 수 있어요. 기기
              이름은 브라우저 정보로 추정한 것이라 정확하지 않을 수 있어요.
              로그아웃해도 대화 기록은 지워지지 않아요.
            </p>
            <SignedInDevices />
            <p className="mt-5 text-sm text-muted-foreground">
              모든 기기(이 기기 포함)에서 한 번에 로그아웃할 수도 있어요.
            </p>
            {confirmEverywhere ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="button-sign-out-everywhere-confirm"
                  onClick={() => void doSignOutEverywhere()}
                  disabled={signingOutEverywhere}
                  className="h-11 px-5 rounded-full bg-foreground text-background text-sm font-semibold disabled:opacity-60"
                >
                  {signingOutEverywhere
                    ? '로그아웃 중...'
                    : '네, 모든 기기에서 로그아웃'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEverywhere(false)}
                  disabled={signingOutEverywhere}
                  className="h-11 px-5 rounded-full border text-sm font-medium"
                >
                  취소
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="button-sign-out-everywhere"
                onClick={() => setConfirmEverywhere(true)}
                className="mt-3 inline-flex items-center gap-1.5 h-11 px-4 rounded-full border text-sm font-medium"
              >
                <LogOut className="size-4" aria-hidden />
                모든 기기에서 로그아웃
              </button>
            )}
            {everywhereError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                로그아웃하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.
              </p>
            )}
          </section>
        )}

        {user && (
          <section
            aria-labelledby="delete-title"
            data-testid="section-delete-account"
            className="mt-6 rounded-2xl border border-destructive/40 p-5"
          >
            <h2
              id="delete-title"
              className="font-display text-xl font-bold flex items-center gap-2 text-destructive"
            >
              <Trash2 className="size-5" aria-hidden />
              계정 삭제
            </h2>
            <div id={deleteDescId} className="mt-2 space-y-2 text-sm">
              <p>
                계정과 계정에 저장된 모든 대화 기록이 영구적으로 삭제되고, 모든
                기기에서 로그아웃돼요. 삭제한 뒤에는 되돌릴 수 없어요.
              </p>
              <p className="text-muted-foreground">
                이 브라우저에 남아 있는 게스트 대화는 계정에 속하지 않으므로
                삭제되지 않아요. 나중에 같은 Google 계정으로 다시 로그인하면 빈
                새 계정으로 시작해요.
              </p>
            </div>
            <label htmlFor={deleteInputId} className="mt-4 block text-sm">
              확인을 위해 <strong>{DELETE_PHRASE}</strong>라고 입력해 주세요.
            </label>
            <input
              id={deleteInputId}
              type="text"
              autoComplete="off"
              data-testid="input-delete-confirm"
              value={deleteText}
              onChange={(e) => setDeleteText(e.target.value)}
              aria-describedby={deleteDescId}
              className="mt-2 w-full max-w-xs h-11 px-4 rounded-xl border bg-background"
            />
            <button
              type="button"
              data-testid="button-delete-account"
              disabled={deleteText.trim() !== DELETE_PHRASE || deletingAccount}
              onClick={() => void doDeleteAccount()}
              className="mt-4 block h-11 px-5 rounded-full bg-destructive text-destructive-foreground text-sm font-semibold disabled:opacity-50"
            >
              {deletingAccount ? '삭제하는 중...' : '계정 영구 삭제'}
            </button>
            {deleteError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                계정을 삭제하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
