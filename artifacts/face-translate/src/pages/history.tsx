import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ArrowLeft, Trash2, RotateCw, Search, X } from 'lucide-react';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { trackEvent } from '@/lib/analytics';
import { ACTIVE_CONVERSATION_KEY, useAuth } from '@/lib/auth';
import { labelsFor } from '@/lib/i18n';
import {
  listConversations,
  getListConversationsQueryKey,
  type ConversationSummary,
  type ListConversationsParams,
  useGetConversationStats,
  getGetConversationStatsQueryKey,
  useDeleteConversation,
} from '@workspace/api-client-react';

/** Page size of GET /conversations (maxItems in the OpenAPI spec). */
const PAGE_SIZE = 100;
/** maxLength of the `q` search parameter in the OpenAPI spec. */
const MAX_SEARCH_LENGTH = 100;
const SEARCH_DEBOUNCE_MS = 300;
/**
 * How long loaded list pages stay cached after leaving the page, so coming
 * back from an opened conversation still shows everything loaded with "더 보기".
 */
const LIST_CACHE_MS = 30 * 60_000;

/**
 * Where the list was when a conversation was opened from it: the search term,
 * the scroll position and how many pages were loaded with "더 보기". Kept in
 * sessionStorage so it survives reloading the opened conversation (or the
 * mobile browser reloading the tab). Consumed once when the list for that
 * term is shown again.
 */
const PLACE_KEY = 'history-list-place';

interface SavedPlace {
  search: string;
  y: number;
  pages: number;
}

function readPlace(): SavedPlace | null {
  try {
    const raw = sessionStorage.getItem(PLACE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedPlace>;
    if (
      typeof p.search !== 'string' ||
      typeof p.y !== 'number' ||
      typeof p.pages !== 'number'
    )
      return null;
    return { search: p.search, y: p.y, pages: Math.max(1, p.pages) };
  } catch {
    return null;
  }
}

function savePlace(place: SavedPlace) {
  try {
    sessionStorage.setItem(PLACE_KEY, JSON.stringify(place));
  } catch {
    // Storage unavailable (e.g. blocked): going back just starts at the top.
  }
}

/** Forget the saved list position (e.g. when leaving history altogether). */
export function forgetHistoryScroll() {
  try {
    sessionStorage.removeItem(PLACE_KEY);
  } catch {
    // Nothing saved if storage is unavailable.
  }
}

/** Reads the search term kept in the `q` query parameter. */
function searchFromQuery(query: string): string {
  return (new URLSearchParams(query).get('q') ?? '').slice(
    0,
    MAX_SEARCH_LENGTH,
  );
}

/** Query string (with leading "?") that keeps `term`, or '' when empty. */
function historySearchQuery(term: string): string {
  return term ? `?${new URLSearchParams({ q: term })}` : '';
}

/** Wraps case-insensitive occurrences of `term` in <mark>. */
function highlight(text: string, term: string): ReactNode {
  if (!term) return text;
  const lower = text.toLowerCase();
  const needle = term.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (
    let at = lower.indexOf(needle);
    at !== -1;
    at = lower.indexOf(needle, from)
  ) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(
      <mark
        key={at}
        className="bg-[hsl(var(--bottom-soft))] text-inherit rounded-sm px-0.5"
      >
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export default function HistoryPage() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const user = session?.user ?? null;
  const [, navigate] = useLocation();
  // The term lives in the URL (/history?q=...) so going back from an opened
  // conversation restores the box, the filtered list and the highlights.
  const urlSearch = searchFromQuery(useSearch());
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [search, setSearch] = useState(() => urlSearch.trim());
  useEffect(() => {
    const next = searchInput.trim();
    const t = setTimeout(() => setSearch(next), next ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => {
    if (search === urlSearch.trim()) return;
    navigate(`/history${historySearchQuery(search)}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  const searching = search !== '';
  const list = useInfiniteQuery({
    // Under the list key so existing invalidations refresh every loaded page.
    queryKey: [...getListConversationsQueryKey(), 'pages', search],
    initialPageParam: undefined as ListConversationsParams | undefined,
    queryFn: ({ pageParam, signal }) =>
      listConversations(searching ? { ...pageParam, q: search } : pageParam, {
        signal,
      }),
    getNextPageParam: (
      lastPage: ConversationSummary[],
    ): ListConversationsParams | undefined => {
      const last = lastPage.at(-1);
      if (!last || lastPage.length < PAGE_SIZE) return undefined;
      return {
        beforeUpdatedAt: new Date(last.updatedAt).toISOString(),
        beforeId: last.id,
      };
    },
    // Keep showing the previous results while a new search loads.
    placeholderData: keepPreviousData,
    gcTime: LIST_CACHE_MS,
  });
  const shownSearch = list.isPlaceholderData ? null : search;
  const conversations = list.data?.pages.flat();
  // Returning from an opened conversation: load as many pages as were shown
  // (after a reload only the first page comes back by itself), then jump back
  // to where the list was, without replaying the card entrance animation.
  const [place] = useState(() => {
    const p = readPlace();
    return p && p.search === search ? p : null;
  });
  const restoring = place !== null;
  const restored = useRef(false);
  const pagesLoaded = list.data?.pages.length ?? 0;
  const needMorePages =
    place !== null &&
    !restored.current &&
    !list.isPlaceholderData &&
    pagesLoaded > 0 &&
    pagesLoaded < place.pages &&
    list.hasNextPage &&
    !list.isFetchNextPageError;
  const { fetchNextPage, isFetching } = list;
  useEffect(() => {
    if (needMorePages && !isFetching) fetchNextPage();
  }, [needMorePages, isFetching, fetchNextPage]);
  useLayoutEffect(() => {
    if (restored.current || !place || !conversations) return;
    if (list.isPlaceholderData || needMorePages || list.isFetchingNextPage)
      return;
    restored.current = true;
    forgetHistoryScroll();
    window.scrollTo(0, place.y);
  }, [
    place,
    conversations,
    list.isPlaceholderData,
    needMorePages,
    list.isFetchingNextPage,
  ]);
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
          data-testid="machine-translation-notice"
          className="mt-1 text-sm text-muted-foreground"
        >
          {labelsFor('KO').machineTranslated}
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

        <div className="mt-8 relative">
          <Search className="size-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="search"
            data-testid="input-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            maxLength={MAX_SEARCH_LENGTH}
            placeholder="제목이나 주고받은 말로 찾기"
            aria-label="지난 대화 검색"
            className="w-full h-12 rounded-full bg-card border pl-11 pr-11 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
          />
          {searchInput && (
            <button
              data-testid="button-clear-search"
              onClick={() => setSearchInput('')}
              aria-label="검색어 지우기"
              className="absolute right-1 top-1/2 -translate-y-1/2 size-10 grid place-items-center rounded-full text-muted-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div
          className={`mt-4 flex flex-col gap-3 transition-opacity ${list.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          {list.isLoading &&
            [0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-muted animate-pulse"
              />
            ))}
          {list.isError && !list.data && (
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
          {conversations && !conversations.length && shownSearch && (
            <div
              data-testid="text-search-empty"
              className="rounded-2xl border border-dashed p-10 text-center"
            >
              <p className="font-display text-xl">
                ‘{shownSearch}’이(가) 들어간 대화가 없어요
              </p>
              <button
                onClick={() => setSearchInput('')}
                className="mt-3 inline-block text-sm text-[hsl(var(--bottom))] underline"
              >
                검색어 지우기
              </button>
            </div>
          )}
          {conversations && !conversations.length && shownSearch === '' && (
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
          {conversations?.map((c, i) => (
            <motion.div
              key={c.id}
              data-testid={`card-conversation-${c.id}`}
              initial={restoring ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (i % PAGE_SIZE) * 0.05 }}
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
                href={`/history/${c.id}${historySearchQuery(shownSearch ?? '')}`}
                data-testid={`link-conversation-${c.id}`}
                onClick={() =>
                  savePlace({
                    search: shownSearch ?? '',
                    y: window.scrollY,
                    pages: list.data?.pages.length ?? 1,
                  })
                }
                className="flex-1 min-w-0"
              >
                <div className="font-display text-lg font-bold truncate">
                  {highlight(
                    c.title ?? c.lastMessage?.originalText ?? '빈 대화',
                    shownSearch ?? '',
                  )}
                </div>
                {shownSearch && c.matchedMessage ? (
                  <div
                    data-testid={`text-match-${c.id}`}
                    className="text-sm text-muted-foreground"
                  >
                    <div className="truncate">
                      {highlight(c.matchedMessage.originalText, shownSearch)}
                    </div>
                    <div className="truncate">
                      {highlight(c.matchedMessage.translatedText, shownSearch)}
                    </div>
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground truncate">
                    {c.lastMessage?.translatedText ?? '전달된 말 없음'}
                  </div>
                )}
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
          {list.hasNextPage && (
            <button
              data-testid="button-load-more"
              onClick={() => list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
              className="mt-2 h-11 rounded-full border text-sm disabled:opacity-60"
            >
              {list.isFetchingNextPage ? '불러오는 중…' : '더 보기'}
            </button>
          )}
          {list.isFetchNextPageError && (
            <p
              data-testid="text-load-more-error"
              className="text-sm text-center text-muted-foreground"
            >
              더 불러오지 못했어요. 다시 눌러 주세요.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
