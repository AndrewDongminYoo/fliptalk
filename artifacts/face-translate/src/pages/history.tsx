import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ArrowLeft, Trash2, RotateCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { trackEvent } from '@/lib/analytics';
import { ACTIVE_CONVERSATION_KEY, useAuth } from '@/lib/auth';
import {
  useListConversations,
  getListConversationsQueryKey,
  useGetConversationStats,
  getGetConversationStatsQueryKey,
  useDeleteConversation,
} from '@workspace/api-client-react';

export default function HistoryPage() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const user = session?.user ?? null;
  const [, navigate] = useLocation();
  const list = useListConversations();
  const stats = useGetConversationStats();
  const del = useDeleteConversation();
  const [confirm, setConfirm] = useState<number | null>(null);

  const remove = (id: number) => {
    del.mutate(
      { id },
      {
        onSuccess: () => {
          trackEvent('conversation_deleted');
          if (localStorage.getItem(ACTIVE_CONVERSATION_KEY) === String(id))
            localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
          qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetConversationStatsQueryKey() });
          setConfirm(null);
        },
      },
    );
  };

  const resume = (id: number) => {
    trackEvent('conversation_resumed', { location: 'history_list' });
    localStorage.setItem(ACTIVE_CONVERSATION_KEY, String(id));
    navigate('/');
  };

  return (
    <div className="min-h-[100dvh] bg-background">
      <div className="max-w-2xl mx-auto px-5 py-8">
        <Link
          href="/"
          data-testid="link-back"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ArrowLeft className="size-4" />
          통역으로 돌아가기
        </Link>
        <h1 className="font-display text-4xl font-bold tracking-tight mt-6">
          지난 대화
        </h1>
        <p className="text-muted-foreground mt-1">
          서로 승인한 말만 기록되어 있어요.
        </p>
        <p
          data-testid="text-history-owner"
          className="mt-3 text-sm rounded-xl bg-muted px-3 py-2"
        >
          {user ? (
            <>
              {user.email ?? user.name ?? 'Google 계정'} 계정에 저장된
              기록이에요. 같은 계정으로 로그인한 다른 기기에서도 볼 수 있어요.
            </>
          ) : (
            <>
              이 브라우저에 게스트로 저장된 기록이에요. 다른 기기에서도 보려면{' '}
              <Link href="/account" className="underline">
                Google로 로그인
              </Link>
              하세요.
            </>
          )}
        </p>

        <div className="mt-6 grid grid-cols-[1fr_1fr_1.6fr] rounded-2xl overflow-hidden gap-px">
          <div className="p-4 bg-[hsl(var(--top-soft))] text-[hsl(222_45%_32%)]">
            <div className="text-[10px] font-mono uppercase tracking-widest opacity-70">
              대화
            </div>
            <div
              data-testid="text-total-conversations"
              className="font-display text-3xl font-bold"
            >
              {stats.data?.totalConversations ?? '–'}
            </div>
          </div>
          <div className="p-4 bg-[hsl(var(--bottom-soft))]">
            <div className="text-[10px] font-mono uppercase tracking-widest opacity-70">
              전달된 말
            </div>
            <div
              data-testid="text-total-messages"
              className="font-display text-3xl font-bold"
            >
              {stats.data?.totalMessages ?? '–'}
            </div>
          </div>
          <div className="p-4 bg-card">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              자주 쓴 언어 쌍
            </div>
            <ul className="mt-1 text-sm space-y-0.5">
              {(stats.data?.topLanguagePairs ?? []).slice(0, 3).map((p) => (
                <li key={p.topLang + p.bottomLang} className="font-mono">
                  {p.bottomLang} ↔ {p.topLang}{' '}
                  <span className="text-muted-foreground">{p.count}</span>
                </li>
              ))}
              {stats.data && !stats.data.topLanguagePairs.length && (
                <li className="text-muted-foreground">아직 없음</li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-3">
          {list.isLoading &&
            [0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-muted animate-pulse"
              />
            ))}
          {list.isError && (
            <div className="rounded-2xl border p-6 text-center">
              <p>목록을 불러오지 못했어요.</p>
              <button
                data-testid="button-retry-list"
                onClick={() => list.refetch()}
                className="mt-3 inline-flex items-center gap-1 text-sm underline"
              >
                <RotateCw className="size-3" />
                다시 시도
              </button>
            </div>
          )}
          {list.data && !list.data.length && (
            <div className="rounded-2xl border border-dashed p-10 text-center">
              <p className="font-display text-xl">
                아직 마주 앉은 기록이 없어요
              </p>
              <Link
                href="/"
                className="mt-3 inline-block text-sm text-[hsl(var(--bottom))] underline"
              >
                첫 대화 시작하기
              </Link>
            </div>
          )}
          {list.data &&
            stats.data &&
            stats.data.totalConversations > list.data.length && (
              <p
                data-testid="text-history-limit"
                className="text-sm text-muted-foreground"
              >
                최근에 사용한 대화 {list.data.length}개만 보여요. 전체{' '}
                {stats.data.totalConversations}개 중 오래된 대화는 목록에 나오지
                않아요.
              </p>
            )}
          {list.data?.map((c, i) => (
            <motion.div
              key={c.id}
              data-testid={`card-conversation-${c.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="group rounded-2xl bg-card shadow-[0_1px_2px_hsl(215_25%_15%/0.05)] p-4 flex gap-4 items-start"
            >
              <div className="flex flex-col items-center gap-1 pt-1">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[hsl(var(--top-soft))] text-[hsl(222_45%_32%)]">
                  {c.topLang}
                </span>
                <span className="w-px h-3 bg-border" />
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[hsl(var(--bottom-soft))] text-[hsl(12_55%_32%)]">
                  {c.bottomLang}
                </span>
              </div>
              <Link
                href={`/history/${c.id}`}
                data-testid={`link-conversation-${c.id}`}
                className="flex-1 min-w-0"
              >
                <div className="font-display text-lg font-bold truncate">
                  {c.title ?? c.lastMessage?.originalText ?? '빈 대화'}
                </div>
                <div className="text-sm text-muted-foreground truncate">
                  {c.lastMessage?.translatedText ?? '전달된 말 없음'}
                </div>
                <div className="text-xs text-muted-foreground mt-1 font-mono">
                  {c.messageCount}개 ·{' '}
                  {formatDistanceToNow(new Date(c.updatedAt), {
                    addSuffix: true,
                    locale: ko,
                  })}
                </div>
              </Link>
              <div className="flex flex-col gap-1 items-end">
                <button
                  data-testid={`button-resume-${c.id}`}
                  onClick={() => resume(c.id)}
                  className="text-sm h-10 px-4 rounded-full bg-foreground text-background"
                >
                  이어가기
                </button>
                {confirm === c.id ? (
                  <div className="flex gap-1">
                    <button
                      data-testid={`button-confirm-delete-${c.id}`}
                      onClick={() => remove(c.id)}
                      className="text-xs px-2 py-1 rounded-full bg-destructive text-destructive-foreground"
                    >
                      삭제
                    </button>
                    <button
                      onClick={() => setConfirm(null)}
                      className="text-xs px-2 py-1"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <button
                    data-testid={`button-delete-${c.id}`}
                    onClick={() => setConfirm(c.id)}
                    className="size-10 grid place-items-center rounded-full text-muted-foreground hover:text-destructive"
                    aria-label="삭제"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
