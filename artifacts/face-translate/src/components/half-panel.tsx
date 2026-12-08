import { trackEvent } from '@/lib/analytics';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { motion } from 'framer-motion';
import {
  Mic,
  Square,
  X,
  AlertCircle,
  RotateCw,
  Plus,
  Keyboard,
  Volume2,
  ChevronDown,
} from 'lucide-react';
import { useCheckTranslation } from '@workspace/api-client-react';
import type { Language, Message } from '@workspace/api-client-react';
import {
  labelsFor,
  labelsLanguageTag,
  languageDirection,
  languageTag,
} from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { registerMicrophone, speakTranslation, stopSpeech } from '@/lib/speech';

type Side = 'top' | 'bottom';

/**
 * Half-panel error states. `rate` (HTTP 429) asks the speaker to wait,
 * because the server sends Retry-After: 60, so it has no immediate retry.
 */
type PanelError = 'key' | 'rate' | 'fail' | 'connection' | 'save' | 'full';

/** Speech recognition errors meaning the microphone permission is denied. */
const MIC_BLOCKED_ERRORS = new Set(['not-allowed', 'service-not-allowed']);
/**
 * Speech recognition errors that are not failures: `aborted` follows our own
 * stop(), and `no-speech` means nothing was said. Every other error code
 * (network, audio-capture, language-not-supported, ...) is reported.
 */
const MIC_QUIET_ERRORS = new Set(['aborted', 'no-speech']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
function getSR(): Rec | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ||
    w.webkitSpeechRecognition ||
    null) as Rec | null;
}

export function HalfPanel(props: {
  solo?: boolean;
  ownerLanguage?: string;
  side: Side;
  lang: Language | undefined;
  otherLang: Language | undefined;
  languages: Language[];
  /** The partner's recent messages, oldest first. */
  incoming: Message[];
  listeningSide: Side | null;
  setListeningSide: (s: Side | null) => void;
  onLangChange: (code: string) => void;
  onApprove: (
    original: string,
    translated: string,
    input: 'voice' | 'typed',
  ) => Promise<void>;
  /** Starts a new conversation with the same languages and sends there. */
  onSendInNewConversation: (
    original: string,
    translated: string,
    input: 'voice' | 'typed',
  ) => Promise<void>;
  translationReady: boolean;
  /** Share of the screen height; the half that is composing grows (#20). */
  weight: number;
  /**
   * Tells the page whether this side is composing, and whether it is typing
   * with the on-screen keyboard up (the text field has focus).
   */
  onComposingChange: (composing: boolean, typing: boolean) => void;
  /**
   * The other side is typing on a short screen (the on-screen keyboard is
   * up): show only the received messages, without language or controls.
   */
  collapsed: boolean;
}) {
  const { side, lang, otherLang, incoming, listeningSide, setListeningSide } =
    props;
  const latestId = incoming.at(-1)?.id;
  // Keep the newest translation in view: scroll to the end, but never past
  // the top of the newest translation, so a long original text below it
  // cannot push it out. When the area resizes (the check panel opens, the
  // keyboard appears), align again only if the reader was following the
  // newest message, not reading earlier ones. scrollIntoView is not used
  // because it would also scroll the locked page.
  const outputRef = useRef<HTMLDivElement>(null);
  // On the newest message's wrapper, not its text: while the wrapper's entry
  // animation transforms it, it becomes the text's offsetParent, but its own
  // offsetTop is measured from the scroll area and ignores the transform.
  const latestRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = outputRef.current;
    if (!box) return;
    const target = () =>
      Math.min(
        latestRef.current?.offsetTop ?? box.scrollHeight,
        box.scrollHeight - box.clientHeight,
      );
    let following = true;
    // Only scrolling right after the reader's own input counts as reading
    // earlier messages; the browser also scrolls when content or the area
    // changes size, and that must not stop the alignment.
    let userInputAt = 0;
    const onUserInput = () => {
      userInputAt = Date.now();
    };
    const align = () => {
      if (following) box.scrollTop = target();
    };
    const onScroll = () => {
      if (Date.now() - userInputAt > 1000) return;
      following = Math.abs(box.scrollTop - target()) <= 2;
    };
    align();
    // pointerdown covers dragging the scrollbar.
    const inputEvents = [
      'wheel',
      'touchmove',
      'keydown',
      'pointerdown',
    ] as const;
    for (const type of inputEvents)
      box.addEventListener(type, onUserInput, { passive: true });
    box.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(align);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => {
      observer.disconnect();
      for (const type of inputEvents)
        box.removeEventListener(type, onUserInput);
      box.removeEventListener('scroll', onScroll);
    };
  }, [latestId]);
  const labelCode = props.solo ? props.ownerLanguage : lang?.code;
  const L = labelsFor(labelCode);
  const uiLang = labelsLanguageTag(labelCode);
  const partnerTurn = props.solo && side === 'top';
  const isTop = side === 'top';
  const [draft, setDraft] = useState('');
  // The result of the last translation check: the forward translation that is
  // sent, and its back-translation that the speaker reads. It belongs to the
  // draft text it was made for (`forText`); editing the draft makes it stale.
  const [checked, setChecked] = useState<{
    forText: string;
    text: string;
    back: string;
    targetLang: string;
    sourceLang: string;
    autoSend: boolean;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<PanelError | null>(null);
  // Which save failed, so that retry repeats that save (not the translation).
  const lastSave = useRef<'send' | 'new'>('send');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const draftVersion = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 3500);
    return () => clearTimeout(timer);
  }, [sent]);
  useEffect(() => {
    draftVersion.current++;
    reqId.current++;
    setChecking(false);
    setSent(false);
  }, [lang?.code, otherLang?.code]);
  const [micTakenOver, setMicTakenOver] = useState(false);
  // Why voice input stopped: the permission is denied, or it failed otherwise.
  const [micIssue, setMicIssue] = useState<'blocked' | 'failed' | null>(null);
  const checkTranslation = useCheckTranslation();
  const mutateRef = useRef(checkTranslation.mutateAsync);
  mutateRef.current = checkTranslation.mutateAsync;
  const reqId = useRef(0);
  const recRef = useRef<Rec | null>(null);
  const usedVoice = useRef(false);
  const SR = getSR();
  // The text field opens from the keyboard button (#20).
  const [typingOpen, setTypingOpen] = useState(false);
  // The on-screen keyboard is up only while the field has focus.
  const [fieldFocused, setFieldFocused] = useState(false);
  const listening = listeningSide === side;

  const trimmed = draft.trim();
  const upToDate =
    !!checked &&
    checked.forText === trimmed &&
    !!trimmed &&
    checked.sourceLang === lang?.code &&
    checked.targetLang === otherLang?.code;

  useEffect(() => {
    setErr(null);
  }, [trimmed]);

  const runCheck = (text: string) => {
    if (!text || !lang || !otherLang) return;
    const id = ++reqId.current;
    setChecking(true);
    setErr(null);
    mutateRef
      .current({
        data: { text, sourceLang: lang.code, targetLang: otherLang.code },
      })
      .then((r) => {
        if (id !== reqId.current) return;
        setChecked({
          forText: text,
          text: r.translatedText,
          back: r.backTranslatedText,
          targetLang: otherLang.code,
          sourceLang: lang.code,
          autoSend: !!partnerTurn,
        });
        trackEvent('translation_checked', { side, language: lang.code });
      })
      .catch((e: { status?: number }) => {
        if (id !== reqId.current) return;
        const reason =
          e?.status === 503
            ? 'key'
            : e?.status === 429
              ? 'rate_limited'
              : e instanceof TypeError && e?.status === undefined
                ? 'connection'
                : 'fail';
        trackEvent('translation_failed', {
          side,
          reason,
          source_lang: lang.code,
          target_lang: otherLang.code,
        });
        setErr(
          reason === 'key'
            ? 'key'
            : reason === 'rate_limited'
              ? 'rate'
              : reason === 'connection'
                ? 'connection'
                : 'fail',
        );
      })
      .finally(() => {
        if (id === reqId.current) setChecking(false);
      });
  };
  const runCheckRef = useRef(runCheck);
  runCheckRef.current = runCheck;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const draftFieldRef = useRef<HTMLTextAreaElement>(null);
  const checkedForRef = useRef<string | null>(null);
  checkedForRef.current = checked?.forText ?? null;

  // Stopping the microphone ends the utterance, so the draft is checked right
  // away. If the other side started its microphone, tell this side why its
  // microphone stopped (the browser allows only one recognizer at a time).
  const wasListening = useRef(false);
  useEffect(() => {
    if (listening) {
      wasListening.current = true;
      setMicTakenOver(false);
      return;
    }
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        /* noop */
      }
      recRef.current = null;
    }
    if (!wasListening.current) return;
    wasListening.current = false;
    if (listeningSide !== null) setMicTakenOver(true);
    const text = draftRef.current.trim();
    if (text !== checkedForRef.current) runCheckRef.current(text);
  }, [listening, listeningSide]);

  /** Stops this side's microphone without checking the draft (send, clear). */
  const stopOwnMicQuietly = () => {
    if (!listening) return;
    wasListening.current = false;
    setListeningSide(null);
  };
  useEffect(
    () => () => {
      try {
        recRef.current?.stop();
      } catch {
        /* noop */
      }
      recRef.current = null;
    },
    [],
  );

  const startListening = () => {
    if (!SR || !lang) return;
    stopSpeech();
    if (partnerTurn)
      trackEvent('partner_turn_started', { language: lang.code });
    draftVersion.current++;
    setSent(false);
    const rec = new SR();
    rec.lang = lang.speechLocale;
    rec.interimResults = true;
    rec.continuous = true;
    const base = draft.trim() ? draft.trim() + ' ' : '';
    rec.onresult = (ev: {
      results: ArrayLike<ArrayLike<{ transcript: string }>>;
    }) => {
      // A stopped recognizer can still deliver a final result; it must not
      // refill a draft that was cleared, sent or edited by hand.
      if (recRef.current !== rec) return;
      let s = '';
      for (let i = 0; i < ev.results.length; i++)
        s += ev.results[i][0].transcript;
      setDraft(base + s);
    };
    rec.onend = () => {
      if (recRef.current === rec) {
        recRef.current = null;
        setListeningSide(null);
      }
    };
    rec.onerror = (ev: { error?: string }) => {
      if (recRef.current === rec) {
        const code = ev?.error ?? '';
        if (MIC_BLOCKED_ERRORS.has(code)) {
          setMicIssue('blocked');
          trackEvent('voice_input_failed', {
            side,
            language: lang.code,
            reason: 'mic_blocked',
          });
        } else if (!MIC_QUIET_ERRORS.has(code)) {
          setMicIssue('failed');
          trackEvent('voice_input_failed', {
            side,
            language: lang.code,
            reason: code || 'unknown',
          });
        }
        recRef.current = null;
        setListeningSide(null);
      }
    };
    recRef.current = rec;
    registerMicrophone(() => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      wasListening.current = false;
      rec.abort();
      setListeningSide(null);
    });
    setMicIssue(null);
    setListeningSide(side);
    try {
      rec.start();
      usedVoice.current = true;
      trackEvent('voice_input_started', { side, language: lang.code });
    } catch {
      recRef.current = null;
      setListeningSide(null);
      setMicIssue('failed');
      trackEvent('voice_input_failed', {
        side,
        language: lang.code,
        reason: 'start_failed',
      });
    }
  };

  const canSend = upToDate && !sending && !checking && props.translationReady;
  const canCheck =
    !!trimmed && !upToDate && !checking && !sending && props.translationReady;

  const send = async () => {
    if (!canSend || !checked) return;
    const version = draftVersion.current;
    lastSave.current = 'send';
    setSending(true);
    setSent(false);
    stopOwnMicQuietly();
    try {
      await props.onApprove(
        trimmed,
        checked.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      if (!mounted.current || version !== draftVersion.current) return;
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setTypingOpen(false);
      setChecked(null);
      setSent(true);
    } catch (e) {
      if (!mounted.current || version !== draftVersion.current) return;
      const full = (e as { status?: number })?.status === 409;
      trackEvent('message_save_failed', {
        side,
        reason: full ? 'conversation_full' : 'error',
      });
      setErr(full ? 'full' : 'save');
    } finally {
      setSending(false);
    }
  };

  const sendInNew = async () => {
    if (!upToDate || !checked || sending) return;
    const version = draftVersion.current;
    lastSave.current = 'new';
    setSending(true);
    setSent(false);
    stopOwnMicQuietly();
    try {
      await props.onSendInNewConversation(
        trimmed,
        checked.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      if (!mounted.current || version !== draftVersion.current) return;
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setTypingOpen(false);
      setChecked(null);
      setErr(null);
      setSent(true);
    } catch {
      if (!mounted.current || version !== draftVersion.current) return;
      trackEvent('message_save_failed', { side, reason: 'new_conversation' });
      setErr('save');
    } finally {
      setSending(false);
    }
  };

  // Only this turn's fresh translation is sent automatically. Failed saves
  // remain in the existing retry/full-conversation UI, never an auto retry loop.
  const attemptedPartnerCheck = useRef<typeof checked>(null);
  useEffect(() => {
    if (
      !partnerTurn ||
      !checked?.autoSend ||
      checking ||
      !canSend ||
      attemptedPartnerCheck.current === checked
    )
      return;
    attemptedPartnerCheck.current = checked;
    void send();
  });

  const clear = () => {
    draftVersion.current++;
    setSent(false);
    if (trimmed) trackEvent('draft_cleared', { side });
    usedVoice.current = false;
    stopOwnMicQuietly();
    reqId.current++;
    setChecking(false);
    setMicTakenOver(false);
    // A denied permission stays: it keeps the keyboard on the top side.
    setMicIssue((issue) => (issue === 'blocked' ? issue : null));
    setDraft('');
    setTypingOpen(false);
    setChecked(null);
    setErr(null);
  };

  /** The primary button: check the draft first, then send the checked text. */
  const primary = () => {
    if (upToDate) {
      void send();
      return;
    }
    // Stopping the microphone checks the draft (see the effect above).
    if (listening) setListeningSide(null);
    else runCheck(trimmed);
  };

  const retry = () => {
    if (err !== 'save') runCheck(trimmed);
    else if (lastSave.current === 'new') void sendInNew();
    else void send();
  };

  const onDraftChange = (value: string) => {
    draftVersion.current++;
    setSent(false);
    // Typing while listening would be overwritten by the next speech result,
    // so editing by hand ends dictation first, without an automatic check.
    stopOwnMicQuietly();
    setMicTakenOver(false);
    setDraft(value);
  };

  // The keyboard belongs to the device owner's (bottom) side. The top side
  // gets it only when it cannot speak, so it can still answer (#20, #19).
  const keyboardAllowed = !isTop || !SR || micIssue === 'blocked';
  const composing =
    listening || typingOpen || !!trimmed || checking || err !== null;
  const onComposingChange = useRef(props.onComposingChange);
  onComposingChange.current = props.onComposingChange;
  useEffect(() => {
    onComposingChange.current(composing, typingOpen && fieldFocused);
  }, [composing, typingOpen, fieldFocused]);

  /** Opens the text field, focused inside the tap so iOS shows the keyboard. */
  const openKeyboard = () => {
    setSent(false);
    stopOwnMicQuietly();
    setMicTakenOver(false);
    flushSync(() => setTypingOpen(true));
    const field = draftFieldRef.current;
    if (field) {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  };

  const latest = incoming.at(-1) ?? null;
  const canPlay =
    typeof window !== 'undefined' && 'speechSynthesis' in window && !!latest;
  /** Reads the newest received translation aloud (a first signal for #18). */
  const [speechNotice, setSpeechNotice] = useState(false);
  const play = () => {
    if (!latest || !canPlay) return;
    setSpeechNotice(false);
    const data = {
      mode: 'split',
      automatic: false,
      language: latest.targetLang,
    };
    trackEvent('translation_playback_requested', data);
    void speakTranslation({
      text: latest.translatedText,
      locale:
        props.languages.find((l) => l.code === latest.targetLang)
          ?.speechLocale ?? languageTag(latest.targetLang),
      onStart: () => trackEvent('translation_playback_started', data),
      onError: (reason) => {
        setSpeechNotice(true);
        trackEvent('translation_playback_failed', { ...data, reason });
      },
    });
    trackEvent('translation_played', { side, language: latest.targetLang });
  };

  // A shrunken half (the other side is composing or just received) shows
  // the partner's newest message smaller and without its original text.
  const compact = props.weight < 1;
  const { collapsed } = props;
  // Translation Attribution (Azure AI Translator terms): one notice for the
  // output area whenever it shows a received translation, the context line,
  // or the back-translation.
  const showsMachineTranslation =
    (!composing && !props.solo && incoming.length > 0) ||
    (composing && !!latest) ||
    (!!trimmed && !err && upToDate && !!checked && !partnerTurn);
  const acc = isTop ? '--top' : '--bottom';
  const accSoft = isTop ? '--top-soft' : '--bottom-soft';

  return (
    <section
      data-testid={`half-${side}`}
      data-composing={composing ? 'true' : 'false'}
      lang={languageTag(lang?.code)}
      dir={languageDirection(labelCode)}
      style={{
        ['--acc' as string]: `var(${acc})`,
        ['--acc-soft' as string]: `var(${accSoft})`,
        ['--acc-active' as string]: `var(${acc}-active)`,
        flexGrow: props.solo ? 0 : props.weight,
      }}
      className={cn(
        'relative basis-0 shrink min-h-0 flex flex-col px-4 sm:px-10 pt-3 pb-3 sm:pt-4 sm:pb-4 gap-2 overflow-hidden bg-background text-foreground transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none',
        isTop && !props.solo && 'rotate-180',
        props.solo && 'basis-auto max-h-[65dvh]',
      )}
    >
      {/* Status is implicitly polite. An explicit aria-live would exempt its
          ancestors from the transcript modal's background hiding. */}
      <p
        role="status"
        aria-atomic="true"
        lang={uiLang}
        data-testid={`text-sent-${side}`}
        className={cn('shrink-0 text-sm text-foreground', !sent && 'sr-only')}
      >
        {sent ? L.sent : ''}
      </p>
      {speechNotice && (
        <p role="status" lang={uiLang}>
          {L.speechUnavailable}
        </p>
      )}
      <header
        lang={uiLang}
        className={cn(
          'shrink-0 flex items-center justify-between gap-3',
          collapsed && 'hidden',
        )}
      >
        <label htmlFor={`language-${side}`} className="sr-only">
          {L.language}
        </label>
        <div className="relative max-w-[65%]">
          <select
            id={`language-${side}`}
            lang={languageTag(lang?.code)}
            data-testid={`select-lang-${side}`}
            value={lang?.code ?? ''}
            onChange={(e) => props.onLangChange(e.target.value)}
            className="h-11 w-full appearance-none rounded-full ps-4 pe-10 text-sm font-semibold bg-[hsl(var(--acc-soft))] text-foreground outline-none focus-visible:ring-2 ring-[hsl(var(--acc))]"
          >
            {props.languages.map((l) => (
              <option
                key={l.code}
                value={l.code}
                lang={languageTag(l.code)}
                dir={languageDirection(l.code)}
              >
                {l.nativeName}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2 text-foreground"
          />
        </div>
        {canPlay && !composing && !props.solo && (
          <button
            type="button"
            data-testid={`button-play-${side}`}
            onClick={play}
            aria-label={L.play}
            className="size-11 grid place-items-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <Volume2 className="size-5" />
          </button>
        )}
      </header>

      {!collapsed && (!SR || micIssue || (micTakenOver && !listening)) && (
        <div lang={uiLang} className="shrink-0 flex flex-col gap-1">
          {!SR && <p className="text-sm text-muted-foreground">{L.noSpeech}</p>}
          {micIssue && !listening && (
            <p
              role="alert"
              data-testid={`text-mic-${micIssue}-${side}`}
              className="flex items-start gap-2 text-sm"
            >
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <span>{micIssue === 'blocked' ? L.micBlocked : L.micFailed}</span>
            </p>
          )}
          {micTakenOver && !listening && (
            <p
              role="status"
              data-testid={`text-mic-taken-over-${side}`}
              className="text-sm text-muted-foreground"
            >
              {L.micTakenOver}
            </p>
          )}
        </div>
      )}

      {/* OUTPUT: the partner's messages, or this side's message while it is
          being composed. Only this area shrinks, so the controls stay. */}
      <div
        ref={outputRef}
        className={cn(
          'relative flex-1 min-h-0 overflow-y-auto flex flex-col',
          props.solo && !composing && 'hidden',
        )}
      >
        {/* my-auto centres short content and still lets tall content scroll
            from its top, which justify-center would cut off. */}
        <div className="my-auto">
          {!composing &&
            !props.solo &&
            incoming.map((m) => {
              const isLatest = m.id === latestId;
              // One element per message, so a message that stops being the
              // newest only changes style instead of animating out and back in.
              return (
                <motion.div
                  key={m.id}
                  ref={isLatest ? latestRef : undefined}
                  initial={{ opacity: 0, y: -40 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, ease: [0.2, 0.7, 0.2, 1] }}
                  className={isLatest ? undefined : 'mb-3'}
                >
                  <p
                    lang={languageTag(m.targetLang)}
                    dir={languageDirection(m.targetLang)}
                    data-testid={
                      isLatest ? `text-output-${side}` : `text-earlier-${side}`
                    }
                    className={
                      !isLatest
                        ? 'font-display text-xl leading-snug text-muted-foreground break-keep'
                        : compact
                          ? 'font-display text-xl sm:text-2xl leading-snug font-semibold break-keep'
                          : 'font-display text-[clamp(2rem,7vw,3.75rem)] leading-[1.2] font-semibold break-keep'
                    }
                  >
                    {m.translatedText}
                  </p>
                  {isLatest && !compact && (
                    <p
                      lang={languageTag(m.sourceLang)}
                      dir={languageDirection(m.sourceLang)}
                      className="mt-3 text-base text-muted-foreground"
                    >
                      {m.originalText}
                    </p>
                  )}
                </motion.div>
              );
            })}
          {!props.solo && !composing && incoming.length === 0 && (
            <motion.p
              lang={uiLang}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-xl max-w-sm leading-relaxed text-muted-foreground break-keep"
            >
              {L.waiting}
            </motion.p>
          )}

          {composing && latest && (
            <p
              lang={languageTag(latest.targetLang)}
              dir={languageDirection(latest.targetLang)}
              data-testid={`text-context-${side}`}
              className="mb-3 text-sm text-muted-foreground truncate"
            >
              {latest.translatedText}
            </p>
          )}
          {composing && listening && !typingOpen && (
            <div lang={uiLang}>
              <p className="text-sm font-semibold text-muted-foreground">
                {L.listening}…
              </p>
              <p
                lang={languageTag(lang?.code)}
                dir={languageDirection(lang?.code)}
                data-testid={`text-dictation-${side}`}
                className="mt-1 font-display text-2xl font-semibold leading-snug break-keep"
              >
                {draft}
              </p>
            </div>
          )}
          {/* The field stays mounted while the keyboard is allowed, so the
              keyboard button can focus it inside the tap. */}
          {keyboardAllowed && (
            <div className={typingOpen ? undefined : 'hidden'}>
              <label htmlFor={`draft-${side}`} className="sr-only">
                {L.message}
              </label>
              <textarea
                ref={draftFieldRef}
                id={`draft-${side}`}
                lang={languageTag(lang?.code)}
                dir={languageDirection(lang?.code)}
                data-testid={`input-draft-${side}`}
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                onFocus={() => setFieldFocused(true)}
                onBlur={() => setFieldFocused(false)}
                placeholder={L.placeholder}
                rows={2}
                className="w-full resize-none rounded-2xl border-2 border-foreground/80 bg-card px-3 py-2 text-lg sm:text-xl leading-snug focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground placeholder:text-muted-foreground"
              />
            </div>
          )}
          {composing && !listening && !typingOpen && trimmed && (
            <p
              lang={languageTag(lang?.code)}
              dir={languageDirection(lang?.code)}
              data-testid={`text-draft-${side}`}
              className="text-base text-muted-foreground break-keep"
            >
              {draft}
            </p>
          )}
          {trimmed && (checking || upToDate || err) && (
            <div className="mt-3 rounded-2xl bg-[hsl(var(--acc-soft))] px-4 py-3">
              {err === 'full' ? (
                <div
                  lang={uiLang}
                  role="alert"
                  data-testid={`alert-full-${side}`}
                  className="flex flex-col items-start gap-2 text-sm"
                >
                  <span className="flex items-start gap-2">
                    <AlertCircle className="size-4 mt-0.5 shrink-0" />
                    <span>{L.conversationFull}</span>
                  </span>
                  <button
                    data-testid={`button-send-new-conversation-${side}`}
                    onClick={sendInNew}
                    disabled={sending}
                    className="h-11 px-4 rounded-full bg-foreground text-background inline-flex items-center gap-2 font-semibold disabled:opacity-40"
                  >
                    <Plus className="size-4" />
                    {L.startNewAndSend}
                  </button>
                </div>
              ) : err ? (
                <div
                  lang={uiLang}
                  role="alert"
                  data-testid={`alert-error-${side}`}
                  data-error={err}
                  className="flex flex-wrap items-center gap-2 text-sm"
                >
                  <AlertCircle className="size-4" />
                  <span>
                    {err === 'key'
                      ? L.keyMissing
                      : err === 'rate'
                        ? L.rateLimited
                        : err === 'save'
                          ? L.saveFailed
                          : err === 'connection'
                            ? L.connectionFailed
                            : L.serverFailed}
                  </span>
                  {(err === 'save' ||
                    err === 'fail' ||
                    err === 'connection') && (
                    <button
                      data-testid={`button-retry-${side}`}
                      onClick={retry}
                      className="h-11 px-3 rounded-full bg-card inline-flex items-center gap-1"
                    >
                      <RotateCw className="size-3.5" />
                      {L.retry}
                    </button>
                  )}
                </div>
              ) : upToDate && checked && !partnerTurn ? (
                <>
                  <div
                    lang={uiLang}
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    {L.understood}
                  </div>
                  <p
                    lang={languageTag(lang?.code)}
                    dir={languageDirection(lang?.code)}
                    data-testid={`text-back-translation-${side}`}
                    className="mt-1 font-display text-2xl font-bold leading-snug break-keep"
                  >
                    {checked.back}
                  </p>
                </>
              ) : (
                <p
                  lang={uiLang}
                  data-testid={`text-checking-${side}`}
                  className="text-lg"
                >
                  {L.translating + '...'}
                </p>
              )}
            </div>
          )}
          {showsMachineTranslation && (
            <p
              lang={uiLang}
              data-testid={`machine-translation-notice-${side}`}
              className="mt-3 text-sm text-muted-foreground"
            >
              {L.machineTranslated}
            </p>
          )}
        </div>
      </div>

      {/* CONTROLS: keyboard and clear, the microphone in the middle, and one
          primary button that checks first and then sends. */}
      <div
        lang={uiLang}
        className={cn(
          'shrink-0 grid grid-cols-3 items-center',
          partnerTurn && 'flex justify-between gap-2',
          collapsed && 'hidden',
        )}
      >
        <div className="flex items-center gap-1">
          {keyboardAllowed && !typingOpen && (
            <button
              type="button"
              data-testid={`button-keyboard-${side}`}
              onClick={openKeyboard}
              aria-label={L.keyboard}
              className="size-11 grid place-items-center rounded-full bg-muted text-foreground"
            >
              <Keyboard className="size-5" />
            </button>
          )}
          {(typingOpen || !!draft) && (
            <button
              type="button"
              data-testid={`button-clear-${side}`}
              onClick={clear}
              aria-label={L.clear}
              className="size-11 grid place-items-center rounded-full text-muted-foreground"
            >
              <X className="size-5" />
            </button>
          )}
        </div>
        <div className="flex justify-center">
          {SR && (
            <button
              type="button"
              data-testid={`button-mic-${side}`}
              onClick={() =>
                listening ? setListeningSide(null) : startListening()
              }
              aria-label={
                listening ? L.stop : partnerTurn ? L.partnerTurn : L.speak
              }
              className={cn(
                'relative shrink-0 rounded-full transition-transform active:scale-95',
                partnerTurn
                  ? 'min-h-11 px-4 flex items-center gap-2'
                  : 'size-16 grid place-items-center',
                listening
                  ? 'bg-[hsl(var(--acc-active))] text-white'
                  : 'bg-[hsl(var(--acc-soft))] text-foreground',
              )}
            >
              {listening && (
                <>
                  <span className="mic-ring absolute inset-0 rounded-full bg-[hsl(var(--acc))]" />
                  <span className="mic-ring d2 absolute inset-0 rounded-full bg-[hsl(var(--acc))]" />
                </>
              )}
              <span className="relative">
                {listening ? (
                  <Square className="size-5 fill-current" />
                ) : (
                  <Mic className="size-7" />
                )}
              </span>
              {partnerTurn && (
                <span className="relative text-sm font-semibold">
                  {L.partnerTurn}
                </span>
              )}
            </button>
          )}
        </div>
        <div className="flex justify-end">
          {(trimmed || typingOpen || checking) &&
            (upToDate ? (
              <button
                type="button"
                data-testid={`button-approve-${side}`}
                onClick={primary}
                disabled={!canSend}
                className="h-12 px-5 shrink-0 whitespace-nowrap rounded-full inline-flex items-center text-base font-semibold bg-foreground text-background transition-all disabled:opacity-20 active:scale-95"
              >
                {L.approve}
              </button>
            ) : (
              <button
                type="button"
                data-testid={`button-check-${side}`}
                onClick={primary}
                disabled={!canCheck}
                className="h-12 px-5 shrink-0 whitespace-nowrap rounded-full inline-flex items-center text-base font-semibold bg-foreground text-background transition-all disabled:opacity-20 active:scale-95"
              >
                {partnerTurn ? L.approve : L.check}
              </button>
            ))}
        </div>
      </div>
    </section>
  );
}
