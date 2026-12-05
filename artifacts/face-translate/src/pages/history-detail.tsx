import { useLayoutEffect } from 'react';
import { Link, useLocation, useParams, useSearch } from 'wouter';
import { format } from 'date-fns';
import { ArrowLeft, Play } from 'lucide-react';
import {
  useGetConversation,
  getGetConversationQueryKey,
} from '@workspace/api-client-react';
import { Transcript } from '@/components/transcript';
import { trackEvent } from '@/lib/analytics';
import { ACTIVE_CONVERSATION_KEY } from '@/lib/auth';
import { forgetHistoryScroll } from './history';

export default function HistoryDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [, navigate] = useLocation();
  // Carries the list's search term (?q=...) so going back restores it.
  const backQuery = useSearch();
  const q = useGetConversation(id, {
    query: { enabled: !!id, queryKey: getGetConversationQueryKey(id) },
  });
  // The list page may have been scrolled far down; start each conversation
  // at its title. (The list restores its own position when we go back.)
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  return (
    <div className="min-h-[100dvh] bg-background">
      <div className="max-w-2xl mx-auto px-5 py-8">
        <Link
          href={`/history${backQuery ? `?${backQuery}` : ''}`}
          data-testid="link-back-history"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ArrowLeft className="size-4" />
          지난 대화
        </Link>
        {q.isLoading && (
          <div className="mt-8 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-2xl bg-muted animate-pulse"
              />
            ))}
          </div>
        )}
        {q.isError && (
          <div className="mt-10 text-center">
            <p className="font-display text-xl">이 대화를 찾을 수 없어요</p>
            <button
              onClick={() => q.refetch()}
              className="mt-2 text-sm underline"
            >
              다시 시도
            </button>
          </div>
        )}
        {q.data && (
          <>
            <div className="mt-6 flex items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-bold">
                  {q.data.title ?? `${q.data.bottomLang} ↔ ${q.data.topLang}`}
                </h1>
                <p className="text-sm text-muted-foreground font-mono mt-1">
                  {format(new Date(q.data.createdAt), 'yyyy.MM.dd HH:mm')} ·{' '}
                  {q.data.messages.length}개
                </p>
              </div>
              <button
                data-testid="button-continue"
                onClick={() => {
                  trackEvent('conversation_resumed', {
                    location: 'history_detail',
                  });
                  localStorage.setItem(ACTIVE_CONVERSATION_KEY, String(id));
                  forgetHistoryScroll();
                  navigate('/');
                }}
                className="shrink-0 inline-flex items-center gap-1.5 h-12 px-5 rounded-full bg-foreground text-background text-sm font-semibold"
              >
                <Play className="size-3.5 fill-current" />이 대화 이어가기
              </button>
            </div>
            <div className="mt-8">
              <Transcript messages={q.data.messages} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
