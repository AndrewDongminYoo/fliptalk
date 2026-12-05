import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import * as Dialog from '@radix-ui/react-dialog';
import {
  History,
  Plus,
  ScrollText,
  X,
  KeyRound,
  UserRound,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetTranslationStatus,
  useListLanguages,
  useCreateConversation,
  useGetConversation,
  getGetConversationQueryKey,
  useUpdateConversation,
  useAddMessage,
  getListConversationsQueryKey,
  getGetConversationStatsQueryKey,
  type ConversationDetail,
} from '@workspace/api-client-react';
import { HalfPanel } from '@/components/half-panel';
import { Transcript } from '@/components/transcript';
import { trackEvent } from '@/lib/analytics';
import { ACTIVE_CONVERSATION_KEY as KEY, useAuth } from '@/lib/auth';
import {
  defaultLanguagePair,
  readStoredLanguagePair,
  storeLanguagePair,
} from '@/lib/language-pair';

/** How many of the partner's messages each half shows. */
const RECENT_MESSAGES = 3;

export default function ConversationPage() {
  const qc = useQueryClient();
  const auth = useAuth();
  const isCurrentIdentity = auth.useIsCurrentIdentity();
  const [activeId, setActiveId] = useState<number>(
    () => Number(localStorage.getItem(KEY)) || 0,
  );
  const [listeningSide, setListeningSide] = useState<'top' | 'bottom' | null>(
    null,
  );
  const [sheet, setSheet] = useState(false);
  const status = useGetTranslationStatus();
  const langs = useListLanguages();
  const create = useCreateConversation();
  const update = useUpdateConversation();
  const add = useAddMessage();
  const conv = useGetConversation(activeId, {
    query: {
      enabled: !!activeId,
      queryKey: getGetConversationQueryKey(activeId),
      retry: false,
    },
  });
  const creating = useRef(false);
  // Full conversation id -> pending/finished replacement conversation.
  const rollovers = useRef(
    new Map<
      number,
      Promise<{ id: number; topLang: string; bottomLang: string }>
    >(),
  );
  const rolloverTargets = useRef(new Set<number>());

  const startNew = (
    topLang: string,
    bottomLang: string,
    trigger: 'auto' | 'button' = 'auto',
  ) => {
    if (creating.current) return;
    creating.current = true;
    create.mutate(
      { data: { topLang, bottomLang } },
      {
        onSuccess: (c) => {
          // A response that arrives after a sign-out/switch belongs to the
          // previous identity and must not be remembered.
          if (!isCurrentIdentity()) return;
          localStorage.setItem(KEY, String(c.id));
          // A new conversation has no messages yet: show it right away
          // instead of waiting for another round trip (GitHub #3).
          qc.setQueryData<ConversationDetail>(
            getGetConversationQueryKey(c.id),
            { ...c, messages: [] },
          );
          setActiveId(c.id);
          trackEvent('conversation_started', {
            trigger,
            top_lang: topLang,
            bottom_lang: bottomLang,
          });
          qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetConversationStatsQueryKey() });
        },
        onSettled: () => {
          creating.current = false;
        },
      },
    );
  };

  // Starts a conversation with the last pair used on this device. A stored
  // pair can only be trusted once the language list is known (if that list
  // fails, its retry screen restarts this); without one the default pair is
  // used right away so the first load is not delayed.
  const startWithDefaultPair = () => {
    if (readStoredLanguagePair() && !langs.data) return;
    const pair = defaultLanguagePair(langs.data ?? []);
    startNew(pair.topLang, pair.bottomLang);
  };

  // The split screen fills the viewport. Lock page scrolling so a swipe on
  // either half does not pull up the public guide below the app (#12). The
  // guide is also made inert: focusing one of its links would scroll the
  // page even with overflow hidden, and the user could not scroll back.
  useEffect(() => {
    const root = document.documentElement;
    const guide = document.getElementById('public-product');
    root.classList.add('conversation-screen');
    if (guide) guide.inert = true;
    return () => {
      root.classList.remove('conversation-screen');
      if (guide) guide.inert = false;
    };
  }, []);

  useEffect(() => {
    if (!activeId || conv.isError) startWithDefaultPair();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, conv.isError, langs.data, langs.isError]);

  const languages = langs.data ?? [];
  const c = conv.data;
  const findLang = (code?: string) => languages.find((l) => l.code === code);
  const topLang = findLang(c?.topLang);
  const bottomLang = findLang(c?.bottomLang);
  const messages = useMemo(() => c?.messages ?? [], [c]);

  // Remember the pair in use so the next new conversation starts with it.
  useEffect(() => {
    if (c?.topLang && c?.bottomLang)
      storeLanguagePair({ topLang: c.topLang, bottomLang: c.bottomLang });
  }, [c?.topLang, c?.bottomLang]);
  // The partner's recent messages, oldest first, so a second message sent in
  // a row does not replace the first one on the other half (#13).
  const recentFrom = (s: 'top' | 'bottom') =>
    messages.filter((m) => m.speaker === s).slice(-RECENT_MESSAGES);

  const changeLang = (side: 'top' | 'bottom', code: string) => {
    if (!c) return;
    update.mutate(
      {
        id: c.id,
        data: side === 'top' ? { topLang: code } : { bottomLang: code },
      },
      {
        onSuccess: () => {
          trackEvent('language_changed', { side, language: code });
          qc.invalidateQueries({ queryKey: getGetConversationQueryKey(c.id) });
          qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
        },
      },
    );
  };

  const approve =
    (side: 'top' | 'bottom') =>
    async (
      originalText: string,
      translatedText: string,
      input: 'voice' | 'typed',
    ) => {
      if (!c) return;
      await add.mutateAsync({
        id: c.id,
        data: {
          speaker: side,
          originalText,
          translatedText,
          sourceLang: side === 'top' ? c.topLang : c.bottomLang,
          targetLang: side === 'top' ? c.bottomLang : c.topLang,
        },
      });
      trackEvent('message_approved', {
        side,
        input,
        source_lang: side === 'top' ? c.topLang : c.bottomLang,
        target_lang: side === 'top' ? c.bottomLang : c.topLang,
        message_number: messages.length + 1,
      });
      await qc.invalidateQueries({
        queryKey: getGetConversationQueryKey(c.id),
      });
      qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetConversationStatsQueryKey() });
    };

  // A full conversation (409) keeps the speaker's draft: start a fresh
  // conversation with the same language pair and send the draft there.
  // Both halves may hit the limit together, so the rollover from a given
  // full conversation is shared: the second half joins the same new
  // conversation instead of creating another (or silently dropping its draft).
  // Any path that does not save the message throws, so the panel keeps the
  // draft and shows an error.
  const sendInNewConversation =
    (side: 'top' | 'bottom') =>
    async (
      originalText: string,
      translatedText: string,
      input: 'voice' | 'typed',
    ) => {
      if (!c) throw new Error('no_conversation');
      const fromId = c.id;
      const { topLang, bottomLang } = c;
      let target: { id: number; topLang: string; bottomLang: string };
      if (rolloverTargets.current.has(fromId)) {
        // This conversation is already the result of a rollover (the other
        // half finished first): send here directly.
        target = { id: fromId, topLang, bottomLang };
      } else {
        let pending = rollovers.current.get(fromId);
        if (!pending) {
          if (creating.current) throw new Error('busy');
          creating.current = true;
          pending = create
            .mutateAsync({ data: { topLang, bottomLang } })
            .then((created) => {
              if (!isCurrentIdentity()) throw new Error('identity_changed');
              rolloverTargets.current.add(created.id);
              localStorage.setItem(KEY, String(created.id));
              trackEvent('conversation_started', {
                trigger: 'conversation_full',
                top_lang: topLang,
                bottom_lang: bottomLang,
              });
              return created;
            })
            .finally(() => {
              creating.current = false;
            });
          rollovers.current.set(fromId, pending);
          // A failed attempt must not block a retry.
          pending.catch(() => {
            if (rollovers.current.get(fromId) === pending)
              rollovers.current.delete(fromId);
          });
        }
        target = await pending;
      }
      const sourceLang = side === 'top' ? target.topLang : target.bottomLang;
      const targetLang = side === 'top' ? target.bottomLang : target.topLang;
      await add.mutateAsync({
        id: target.id,
        data: {
          speaker: side,
          originalText,
          translatedText,
          sourceLang,
          targetLang,
        },
      });
      // A response that arrives after a sign-out/switch belongs to the
      // previous identity: do not touch the shared cache or active state.
      if (!isCurrentIdentity()) throw new Error('identity_changed');
      trackEvent('message_approved', {
        side,
        input,
        source_lang: sourceLang,
        target_lang: targetLang,
      });
      setActiveId(target.id);
      await qc.invalidateQueries({
        queryKey: getGetConversationQueryKey(target.id),
      });
      qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetConversationStatsQueryKey() });
    };

  const ready = status.data?.configured !== false;

  // A failed create (or language list) would otherwise leave the skeleton up
  // until a reload: offer a retry instead.
  const createFailed = !c && create.isError && !create.isPending;
  const langsFailed = langs.isError && !langs.data && !langs.isFetching;
  if (createFailed || langsFailed) {
    const retry = () => {
      if (langsFailed) void langs.refetch();
      if (createFailed) startWithDefaultPair();
    };
    return (
      <div className="h-[100dvh] grid place-items-center p-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <p
            id="start-error"
            role="alert"
            className="font-display text-base text-foreground"
          >
            대화를 시작하지 못했어요. 연결을 확인하고 다시 시도해 주세요.
          </p>
          <button
            type="button"
            data-testid="button-retry-start"
            aria-describedby="start-error"
            onClick={retry}
            className="min-h-11 px-5 rounded-full bg-primary text-primary-foreground font-display text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  if (!c || langs.isLoading) {
    return (
      <div className="h-[100dvh] flex flex-col">
        <div className="flex-1 bg-muted animate-pulse" />
        <div className="h-12 grid place-items-center font-display text-sm text-muted-foreground">
          {conv.isError || langs.isError
            ? '연결을 다시 시도하는 중...'
            : '통역 자리를 준비하고 있어요'}
        </div>
        <div className="flex-1 bg-muted/60 animate-pulse" />
      </div>
    );
  }

  return (
    <Dialog.Root open={sheet} onOpenChange={setSheet}>
      <div className="h-[100dvh] flex flex-col overflow-hidden">
        <HalfPanel
          side="top"
          lang={topLang}
          otherLang={bottomLang}
          languages={languages}
          incoming={recentFrom('bottom')}
          listeningSide={listeningSide}
          setListeningSide={setListeningSide}
          onLangChange={(code) => changeLang('top', code)}
          onApprove={approve('top')}
          onSendInNewConversation={sendInNewConversation('top')}
          translationReady={ready}
        />

        <div className="relative z-10 shrink-0 bg-background border-y border-border">
          {!ready && (
            <div
              data-testid="banner-key"
              className="flex items-center justify-center gap-2 px-4 py-1.5 text-xs bg-[hsl(45_80%_92%)] text-[hsl(35_50%_28%)]"
            >
              <KeyRound className="size-3.5" /> DeepL 키가 아직 연결되지 않아
              번역이 동작하지 않아요. 키를 연결하면 바로 사용할 수 있어요.
            </div>
          )}
          <div className="flex items-center justify-between px-4 h-14 max-sm:h-12">
            <span className="inline-flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight">
              <span className="flex -space-x-1">
                <span className="size-2.5 rounded-full bg-[hsl(var(--top))]" />
                <span className="size-2.5 rounded-full bg-[hsl(var(--bottom))]" />
              </span>
              <span className="max-[400px]:sr-only">마주보기 번역</span>
            </span>
            <span className="hidden sm:block text-[11px] font-mono text-muted-foreground">
              {messages.length}개의 대화 · {c.topLang} / {c.bottomLang}
            </span>
            <div className="flex items-center gap-1">
              <Dialog.Trigger asChild>
                <button
                  data-testid="button-open-transcript"
                  onClick={() => {
                    trackEvent('transcript_opened', {
                      message_count: messages.length,
                    });
                  }}
                  className="size-11 grid place-items-center rounded-full hover:bg-muted"
                  aria-label="이번 대화 기록"
                >
                  <ScrollText className="size-4" />
                </button>
              </Dialog.Trigger>
              <Link
                href="/account"
                data-testid="link-account"
                className="size-11 grid place-items-center rounded-full hover:bg-muted"
                aria-label={
                  auth.session?.user
                    ? `계정: ${auth.session.user.name ?? auth.session.user.email ?? 'Google'} 로그인됨`
                    : '계정: 게스트로 사용 중'
                }
              >
                <UserRound className="size-4" />
              </Link>
              <Link
                href="/history"
                data-testid="link-history"
                className="size-11 grid place-items-center rounded-full hover:bg-muted"
                aria-label="지난 대화"
              >
                <History className="size-4" />
              </Link>
              <button
                data-testid="button-new-conversation"
                onClick={() => startNew(c.topLang, c.bottomLang, 'button')}
                className="ml-1 inline-flex items-center gap-1 h-11 px-4 max-sm:px-3 whitespace-nowrap rounded-full text-sm font-medium bg-muted"
              >
                <Plus className="size-3.5" />새 대화
              </button>
            </div>
          </div>
        </div>

        <HalfPanel
          side="bottom"
          lang={bottomLang}
          otherLang={topLang}
          languages={languages}
          incoming={recentFrom('top')}
          listeningSide={listeningSide}
          setListeningSide={setListeningSide}
          onLangChange={(code) => changeLang('bottom', code)}
          onApprove={approve('bottom')}
          onSendInNewConversation={sendInNewConversation('bottom')}
          translationReady={ready}
        />

        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/30" />
          <Dialog.Content
            lang="ko"
            aria-modal="true"
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 w-full max-h-[82dvh] overflow-y-auto rounded-t-3xl bg-background p-6"
          >
            <div className="flex items-center justify-between mb-4">
              <Dialog.Title className="font-display text-2xl font-bold">
                이번 대화
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  data-testid="button-close-transcript"
                  aria-label="대화 기록 닫기"
                  className="size-11 grid place-items-center rounded-full hover:bg-muted"
                >
                  <X className="size-5" />
                </button>
              </Dialog.Close>
            </div>
            <Transcript messages={messages} />
          </Dialog.Content>
        </Dialog.Portal>
      </div>
    </Dialog.Root>
  );
}
