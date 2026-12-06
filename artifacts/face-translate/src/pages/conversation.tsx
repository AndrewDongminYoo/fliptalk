import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ChevronRight,
  GripVertical,
  History,
  Plus,
  ScrollText,
  X,
  KeyRound,
  UserRound,
  Volume2,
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
  type Message,
} from '@workspace/api-client-react';
import { HalfPanel } from '@/components/half-panel';
import { Transcript } from '@/components/transcript';
import { OnePersonThread } from '@/components/one-person-thread';
import {
  labelsFor,
  languageDirection,
  labelsLanguageTag,
  languageTag,
} from '@/lib/i18n';
import {
  readConversationMode,
  storeConversationMode,
  type ConversationMode,
} from '@/lib/conversation-mode';
import { speakTranslation, stopSpeech } from '@/lib/speech';
import { trackEvent } from '@/lib/analytics';
import { ACTIVE_CONVERSATION_KEY as KEY, useAuth } from '@/lib/auth';
import {
  defaultLanguagePair,
  readStoredLanguagePair,
  storeLanguagePair,
} from '@/lib/language-pair';

type Side = 'top' | 'bottom';

const SHORT_SCREEN = '(max-height: 559px)';

/** How many of the partner's messages each half shows. */
const RECENT_MESSAGES = 3;

export default function ConversationPage() {
  const [mode, setMode] = useState<ConversationMode>(readConversationMode);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [playingId, setPlayingId] = useState<number | null>(null);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  useEffect(() => () => stopSpeech(), []);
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
  // On a short screen (a phone held sideways) a shrunken half cannot fit its
  // controls, so both halves keep the same size there.
  const [shortScreen, setShortScreen] = useState(
    () => window.matchMedia(SHORT_SCREEN).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(SHORT_SCREEN);
    const update = () => setShortScreen(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  // The side that is composing grows; when nobody is, the side that received
  // the last message does (#20).
  const [composingSide, setComposingSide] = useState<Side | null>(null);
  const composingNow = useRef<Record<Side, boolean>>({
    top: false,
    bottom: false,
  });
  // The side typing on the on-screen keyboard, if any.
  const [typingSide, setTypingSide] = useState<Side | null>(null);
  const onComposingChange =
    (side: Side) => (composing: boolean, typing: boolean) => {
      setTypingSide((cur) => (typing ? side : cur === side ? null : cur));
      composingNow.current[side] = composing;
      const other = side === 'top' ? 'bottom' : 'top';
      if (composing) setComposingSide(side);
      else
        setComposingSide((cur) =>
          cur === side ? (composingNow.current[other] ? other : null) : cur,
        );
    };
  // The menu behind the handle at the right end of the divider (#20).
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number } | null>(null);
  const menuDrag = useRef<number | null>(null);
  const refocusHandle = useRef(false);
  // The key event that the transcript sheet used to close itself.
  const sheetEscape = useRef<KeyboardEvent | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current
      ?.querySelector<HTMLElement>('[data-testid="button-new-conversation"]')
      ?.focus();
    // The transcript sheet is opened from the menu; while it is open the
    // menu stays, so focus can return to its opener when the sheet closes.
    const dialogOpen = () => !!document.querySelector('[role="dialog"]');
    const close = () => {
      // Return focus to the handle only if it was in the menu.
      refocusHandle.current = !!menuRef.current?.contains(
        document.activeElement,
      );
      setMenuOpen(false);
    };
    const closeOutside = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node) || dialogOpen()) return;
      close();
    };
    const closeOnEscape = (e: KeyboardEvent) => {
      // An Escape that closed the transcript sheet closes only the sheet.
      if (e.key === 'Escape' && e !== sheetEscape.current && !dialogOpen())
        close();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);
  // The handle is not rendered while the menu is open, so focus returns to
  // it after the menu closes.
  useEffect(() => {
    if (menuOpen || !refocusHandle.current) return;
    refocusHandle.current = false;
    handleRef.current?.focus();
  }, [menuOpen]);
  const closeMenu = () => {
    refocusHandle.current = true;
    setMenuOpen(false);
  };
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
  const L = labelsFor(c?.bottomLang);
  const playback = (message: Message, automatic = false) => {
    setSpeechNotice(null);
    stopSpeech();
    // Stop recognition before manual playback as well as the reverse.
    setListeningSide(null);
    setPlayingId(message.id);
    const data = {
      mode: modeRef.current,
      automatic,
      language: message.targetLang,
    };
    trackEvent('translation_playback_requested', data);
    void speakTranslation({
      text: message.translatedText,
      locale:
        findLang(message.targetLang)?.speechLocale ??
        languageTag(message.targetLang),
      onStart: () => trackEvent('translation_playback_started', data),
      onEnd: () => setPlayingId(null),
      onError: (reason) => {
        setPlayingId(null);
        setSpeechNotice(L.speechUnavailable);
        trackEvent('translation_playback_failed', { ...data, reason });
      },
    });
  };
  const switchMode = () => {
    const next = mode === 'split' ? 'solo' : 'split';
    stopSpeech();
    setListeningSide(null);
    setSpeechNotice(null);
    setMode(next);
    storeConversationMode(next);
    trackEvent('conversation_mode_changed', { from: mode, to: next });
    closeMenu();
  };

  // Remember the pair in use so the next new conversation starts with it.
  useEffect(() => {
    if (c?.topLang && c?.bottomLang)
      storeLanguagePair({ topLang: c.topLang, bottomLang: c.bottomLang });
  }, [c?.topLang, c?.bottomLang]);
  // The partner's recent messages, oldest first, so a second message sent in
  // a row does not replace the first one on the other half (#13).
  const recentFrom = (s: 'top' | 'bottom') =>
    messages.filter((m) => m.speaker === s).slice(-RECENT_MESSAGES);
  // Height shares of the two halves: the composing side, else the side that
  // received the last message, gets about 70% (#20).
  const lastSpeaker = messages.at(-1)?.speaker;
  const grow: Side | null =
    composingSide ??
    (lastSpeaker ? (lastSpeaker === 'top' ? 'bottom' : 'top') : null);
  // Flex weights: equal halves are 1:1; 1.4:0.6 gives about 70:30.
  // While one side types, the on-screen keyboard takes about half the
  // screen, so the waiting side folds to its received messages and the
  // typing side gets the rest, whatever the screen height. Otherwise a short
  // screen keeps both halves equal.
  const collapsed = (side: Side) =>
    typingSide !== null && typingSide !== side && listeningSide !== side;
  const weight = (side: Side) =>
    collapsed(side)
      ? 0.45
      : collapsed(side === 'top' ? 'bottom' : 'top')
        ? 1.55
        : grow === null || shortScreen
          ? 1
          : grow === side
            ? 1.4
            : 0.6;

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
      if (!c) throw new Error('no_conversation');
      const saved = await add.mutateAsync({
        id: c.id,
        data: {
          speaker: side,
          originalText,
          translatedText,
          sourceLang: side === 'top' ? c.topLang : c.bottomLang,
          targetLang: side === 'top' ? c.bottomLang : c.topLang,
        },
      });
      if (!isCurrentIdentity()) throw new Error('identity_changed');
      if (modeRef.current === 'solo' && side === 'bottom')
        playback(saved, true);
      if (modeRef.current === 'solo' && side === 'top')
        trackEvent('partner_turn_saved', { input, language: c.topLang });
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
      const saved = await add.mutateAsync({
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
      if (modeRef.current === 'solo' && side === 'bottom')
        playback(saved, true);
      if (modeRef.current === 'solo' && side === 'top')
        trackEvent('partner_turn_saved', { input, language: sourceLang });
      // Keep the panels mounted across rollover, including their sender
      // feedback and either speaker's in-progress draft.
      qc.setQueryData<ConversationDetail>(
        getGetConversationQueryKey(target.id),
        (previous) => ({
          ...target,
          title: previous?.title ?? null,
          createdAt: previous?.createdAt ?? saved.createdAt,
          updatedAt: saved.createdAt,
          messages: [
            ...(previous?.messages ?? []).filter((m) => m.id !== saved.id),
            saved,
          ],
        }),
      );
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
        {mode === 'solo' && (
          <OnePersonThread
            messages={messages}
            ownerLanguage={c.bottomLang}
            languages={languages}
            playingId={playingId}
            onPlay={playback}
            onStop={() => {
              stopSpeech();
              setPlayingId(null);
            }}
            notice={speechNotice}
          />
        )}
        <HalfPanel
          solo={mode === 'solo'}
          ownerLanguage={c.bottomLang}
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
          weight={weight('top')}
          collapsed={collapsed('top')}
          onComposingChange={onComposingChange('top')}
        />

        {/* The divider is a thin hinge; its handle at the right end opens
            the menu by a tap or by dragging it out to the left (#20). */}
        <div className="relative z-10 shrink-0">
          {!ready && (
            <div
              data-testid="banner-key"
              className="flex items-center justify-center gap-2 px-4 py-1.5 text-xs bg-[hsl(45_80%_92%)] text-[hsl(35_50%_28%)]"
            >
              <KeyRound className="size-3.5" /> DeepL 키가 아직 연결되지 않아
              번역이 동작하지 않아요. 키를 연결하면 바로 사용할 수 있어요.
            </div>
          )}
          <div className="relative h-px bg-border">
            {!menuOpen && (
              <button
                ref={handleRef}
                type="button"
                data-testid="button-menu"
                aria-label="메뉴 열기"
                aria-expanded={false}
                aria-controls="conversation-menu"
                onPointerDown={(e) => {
                  drag.current = { x: e.clientX };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (d && d.x - e.clientX > 24) {
                    // The handle unmounts, so its click never comes.
                    drag.current = null;
                    setMenuOpen(true);
                  }
                }}
                onPointerUp={() => {
                  drag.current = null;
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
                onClick={() => setMenuOpen(true)}
                className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-12 rounded-l-2xl bg-muted shadow-[-1px_0_3px_hsl(215_25%_15%/0.12)] grid place-items-center text-muted-foreground touch-none"
              >
                <GripVertical className="size-4" />
              </button>
            )}
            {menuOpen && (
              <div
                ref={menuRef}
                id="conversation-menu"
                onPointerDown={(e) => {
                  menuDrag.current = e.clientX;
                }}
                onPointerMove={(e) => {
                  // Sliding the menu back to the right closes it.
                  if (
                    menuDrag.current !== null &&
                    e.clientX - menuDrag.current > 40
                  ) {
                    menuDrag.current = null;
                    closeMenu();
                  }
                }}
                onPointerUp={() => {
                  menuDrag.current = null;
                }}
                onPointerCancel={() => {
                  menuDrag.current = null;
                }}
                role="group"
                aria-label="메뉴"
                className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[72px] max-w-[100vw] touch-none flex flex-wrap justify-end items-stretch rounded-l-2xl bg-card shadow-[-2px_0_12px_hsl(215_25%_15%/0.16)] pl-2 pr-1 text-[11px] font-medium"
              >
                <button
                  type="button"
                  data-testid="button-switch-mode"
                  lang={labelsLanguageTag(c.bottomLang)}
                  dir={languageDirection(c.bottomLang)}
                  onClick={switchMode}
                  className="w-20 shrink-0 min-h-[72px] px-1 flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-muted"
                >
                  <Volume2 className="size-5" />
                  {mode === 'split' ? L.soloMode : L.splitMode}
                </button>
                <button
                  type="button"
                  data-testid="button-new-conversation"
                  onClick={() => {
                    setMenuOpen(false);
                    startNew(c.topLang, c.bottomLang, 'button');
                  }}
                  className="w-16 shrink-0 min-h-11 flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-muted"
                >
                  <Plus className="size-5" />새 대화
                </button>
                <Dialog.Trigger asChild>
                  <button
                    type="button"
                    data-testid="button-open-transcript"
                    onClick={() => {
                      trackEvent('transcript_opened', {
                        message_count: messages.length,
                      });
                    }}
                    className="w-16 shrink-0 min-h-11 flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-muted"
                    aria-label="이번 대화 기록"
                  >
                    <ScrollText className="size-5" />
                    <span aria-hidden="true">이번 대화</span>
                  </button>
                </Dialog.Trigger>
                <Link
                  href="/history"
                  data-testid="link-history"
                  className="w-16 shrink-0 min-h-11 flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-muted"
                >
                  <History className="size-5" />
                  지난 대화
                </Link>
                <Link
                  href="/account"
                  data-testid="link-account"
                  className="w-16 shrink-0 min-h-11 flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-muted"
                  aria-label={
                    auth.session?.user
                      ? `계정: ${auth.session.user.name ?? auth.session.user.email ?? 'Google'} 로그인됨`
                      : '계정: 게스트로 사용 중'
                  }
                >
                  <UserRound className="size-5" />
                  <span aria-hidden="true">계정</span>
                </Link>
                <button
                  type="button"
                  data-testid="button-close-menu"
                  onClick={closeMenu}
                  aria-label="메뉴 닫기"
                  className="w-11 shrink-0 min-h-11 grid place-items-center rounded-xl text-muted-foreground hover:bg-muted"
                >
                  <ChevronRight className="size-5" />
                </button>
              </div>
            )}
          </div>
        </div>

        <HalfPanel
          solo={mode === 'solo'}
          ownerLanguage={c.bottomLang}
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
          weight={weight('bottom')}
          collapsed={collapsed('bottom')}
          onComposingChange={onComposingChange('bottom')}
        />

        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/30" />
          <Dialog.Content
            onEscapeKeyDown={(e) => {
              sheetEscape.current = e;
            }}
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
