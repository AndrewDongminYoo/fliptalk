import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Laptop, Smartphone, Tablet } from 'lucide-react';
import {
  getListAuthSessionsQueryKey,
  useListAuthSessions,
  useRevokeAuthSession,
  type AuthSessionInfo,
} from '@workspace/api-client-react';
import { isSessionExpiredError, useAuth } from '@/lib/auth';
import { useToast } from '@/hooks/use-toast';
import { trackEvent } from '@/lib/analytics';

const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : dateFormat.format(d);
}

export function deviceName(s: AuthSessionInfo): string {
  if (s.browser && s.os) return `${s.os}의 ${s.browser}`;
  return s.os ?? s.browser ?? '알 수 없는 기기';
}

function DeviceIcon({ os }: { os: string | null }) {
  const Icon =
    os === 'iPhone' || os === 'Android'
      ? Smartphone
      : os === 'iPad'
        ? Tablet
        : Laptop;
  return <Icon className="size-5 shrink-0 mt-0.5" aria-hidden />;
}

/** Lists the account's signed-in devices and signs out one other device. */
export function SignedInDevices() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { session, refresh } = useAuth();
  const list = useListAuthSessions({
    query: { queryKey: getListAuthSessionsQueryKey(), staleTime: 0 },
  });
  const revoke = useRevokeAuthSession();
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [errorId, setErrorId] = useState<number | null>(null);

  const doRevoke = (s: AuthSessionInfo) => {
    if (!session?.csrfToken) return;
    setErrorId(null);
    setPendingId(s.id);
    revoke.mutate(
      { sessionId: s.id, data: { csrfToken: session.csrfToken } },
      {
        onSuccess: () => {
          trackEvent('device_signed_out');
          toast({ title: `${deviceName(s)}에서 로그아웃했어요` });
          setConfirmId(null);
        },
        onError: (err) => {
          // Our own session may have ended meanwhile: re-check who we are.
          if (isSessionExpiredError(err)) void refresh();
          // Already signed out elsewhere: the refreshed list drops it.
          else if ((err as { status?: number }).status !== 404)
            setErrorId(s.id);
        },
        onSettled: () => {
          setPendingId(null);
          void qc.invalidateQueries({
            queryKey: getListAuthSessionsQueryKey(),
          });
        },
      },
    );
  };

  if (list.isPending) {
    return (
      <p role="status" className="mt-4 text-sm text-muted-foreground">
        로그인된 기기를 불러오는 중...
      </p>
    );
  }
  if (list.isError) {
    return (
      <div role="alert" className="mt-4 text-sm">
        <p className="text-destructive">
          로그인된 기기 목록을 불러오지 못했어요.
        </p>
        <button
          type="button"
          onClick={() => void list.refetch()}
          className="mt-1 underline min-h-11"
        >
          다시 시도
        </button>
      </div>
    );
  }

  const sessions = list.data.sessions;
  return (
    <ul data-testid="list-devices" className="mt-4 divide-y rounded-xl border">
      {sessions.map((s) => {
        const created = formatDate(s.createdAt);
        const lastSeen = formatDate(s.lastSeenAt);
        const name = deviceName(s);
        return (
          <li
            key={s.id}
            data-testid={`row-device-${s.id}`}
            className="flex flex-wrap items-start gap-3 p-4"
          >
            <DeviceIcon os={s.os} />
            <div className="min-w-0 flex-1">
              <p className="font-medium flex flex-wrap items-center gap-2">
                {name}
                {s.current && (
                  <span
                    data-testid="badge-this-device"
                    className="rounded-full bg-[hsl(var(--top-soft))] px-2 py-0.5 text-xs font-semibold"
                  >
                    이 기기
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {created && <>로그인: {created}</>}
                {lastSeen && <> · 최근 사용: {lastSeen}</>}
              </p>
              {errorId === s.id && (
                <p role="alert" className="mt-1 text-sm text-destructive">
                  로그아웃하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.
                </p>
              )}
            </div>
            {!s.current &&
              (confirmId === s.id ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    data-testid={`button-revoke-confirm-${s.id}`}
                    onClick={() => doRevoke(s)}
                    disabled={pendingId === s.id}
                    aria-label={`${name}에서 로그아웃 확인`}
                    className="h-11 px-4 rounded-full bg-foreground text-background text-sm font-semibold disabled:opacity-60"
                  >
                    {pendingId === s.id ? '로그아웃 중...' : '로그아웃'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmId(null)}
                    disabled={pendingId === s.id}
                    className="h-11 px-4 rounded-full border text-sm font-medium"
                  >
                    취소
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid={`button-revoke-${s.id}`}
                  onClick={() => setConfirmId(s.id)}
                  aria-label={`${name}에서 로그아웃`}
                  className="h-11 px-4 rounded-full border text-sm font-medium"
                >
                  로그아웃
                </button>
              ))}
          </li>
        );
      })}
    </ul>
  );
}
