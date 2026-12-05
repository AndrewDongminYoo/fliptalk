import { trackEvent } from '@/lib/analytics';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Mic,
  Square,
  Check,
  X,
  AlertCircle,
  RotateCw,
  Plus,
  Languages,
} from 'lucide-react';
import { useCheckTranslation } from '@workspace/api-client-react';
import type { Language, Message } from '@workspace/api-client-react';
import { labelsFor, labelsLanguageTag, languageTag } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Side = 'top' | 'bottom';

/**
 * Half-panel error states. `rate` (HTTP 429) asks the speaker to wait,
 * because the server sends Retry-After: 60, so it has no immediate retry.
 */
type PanelError = 'key' | 'rate' | 'fail' | 'save' | 'full';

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
    const align = () => {
      if (following) box.scrollTop = target();
    };
    const onScroll = () => {
      following = Math.abs(box.scrollTop - target()) <= 2;
    };
    align();
    box.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(align);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', onScroll);
    };
  }, [latestId]);
  const L = labelsFor(lang?.code);
  const uiLang = labelsLanguageTag(lang?.code);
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
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<PanelError | null>(null);
  // Which save failed, so that retry repeats that save (not the translation).
  const lastSave = useRef<'send' | 'new'>('send');
  const [sending, setSending] = useState(false);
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
  const listening = listeningSide === side;

  const trimmed = draft.trim();
  const upToDate = !!checked && checked.forText === trimmed && !!trimmed;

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
  // On phones the field is one line tall; while dictating, keep the newest
  // recognised words in view instead of the first line.
  const draftFieldRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = draftFieldRef.current;
    if (listening && field) field.scrollTop = field.scrollHeight;
  }, [draft, listening]);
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
    },
    [],
  );

  const startListening = () => {
    if (!SR || !lang) return;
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
    lastSave.current = 'send';
    setSending(true);
    stopOwnMicQuietly();
    try {
      await props.onApprove(
        trimmed,
        checked.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setChecked(null);
    } catch (e) {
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
    lastSave.current = 'new';
    setSending(true);
    stopOwnMicQuietly();
    try {
      await props.onSendInNewConversation(
        trimmed,
        checked.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setChecked(null);
      setErr(null);
    } catch {
      trackEvent('message_save_failed', { side, reason: 'new_conversation' });
      setErr('save');
    } finally {
      setSending(false);
    }
  };

  const clear = () => {
    if (trimmed) trackEvent('draft_cleared', { side });
    usedVoice.current = false;
    stopOwnMicQuietly();
    reqId.current++;
    setChecking(false);
    setMicTakenOver(false);
    setMicIssue(null);
    setDraft('');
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
    // Typing while listening would be overwritten by the next speech result,
    // so editing by hand ends dictation first, without an automatic check.
    stopOwnMicQuietly();
    setMicTakenOver(false);
    setDraft(value);
  };

  const acc = isTop ? '--top' : '--bottom';
  const accSoft = isTop ? '--top-soft' : '--bottom-soft';

  return (
    <section
      data-testid={`half-${side}`}
      lang={languageTag(lang?.code)}
      style={{
        ['--acc' as string]: `var(${acc})`,
        ['--acc-soft' as string]: `var(${accSoft})`,
        ['--acc-active' as string]: `var(${acc}-active)`,
      }}
      className={cn(
        'relative flex-1 min-h-0 flex flex-col px-5 sm:px-10 pt-4 pb-4 gap-3 max-sm:px-4 max-sm:pt-2 max-sm:pb-2 max-sm:gap-2 overflow-hidden bg-background text-foreground',
        isTop && 'rotate-180',
      )}
    >
      <header
        lang={uiLang}
        className="shrink-0 flex items-center justify-between gap-3"
      >
        <span className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground max-sm:hidden">
          <span className="size-2 rounded-full bg-[hsl(var(--acc))]" />
          {L.theySaid}
        </span>
        <div className="flex flex-col items-end gap-1">
          <label
            htmlFor={`language-${side}`}
            className="text-xs font-medium text-muted-foreground max-sm:sr-only"
          >
            {L.language} · {isTop ? '1' : '2'}
          </label>
          <select
            id={`language-${side}`}
            lang={languageTag(lang?.code)}
            data-testid={`select-lang-${side}`}
            value={lang?.code ?? ''}
            onChange={(e) => props.onLangChange(e.target.value)}
            className="h-11 rounded-full px-4 text-base font-medium bg-[hsl(var(--acc-soft))] text-foreground outline-none focus-visible:ring-2 ring-[hsl(var(--acc))]"
          >
            {props.languages.map((l) => (
              <option key={l.code} value={l.code} lang={languageTag(l.code)}>
                {l.nativeName}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* OUTPUT */}
      <div
        ref={outputRef}
        className="relative flex-1 min-h-0 overflow-y-auto flex flex-col"
      >
        {/* my-auto centres short content and still lets tall content scroll
            from its top, which justify-center would cut off. */}
        <div className="my-auto">
          {incoming.map((m) => {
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
                  data-testid={
                    isLatest ? `text-output-${side}` : `text-earlier-${side}`
                  }
                  className={
                    isLatest
                      ? 'font-display text-[clamp(2rem,7vw,3.75rem)] leading-[1.2] font-semibold'
                      : 'font-display text-xl leading-snug text-muted-foreground'
                  }
                >
                  {m.translatedText}
                </p>
                {isLatest && (
                  <p
                    lang={languageTag(m.sourceLang)}
                    className="mt-3 text-base text-muted-foreground"
                  >
                    {m.originalText}
                  </p>
                )}
              </motion.div>
            );
          })}
          {incoming.length === 0 && (
            <motion.p
              lang={uiLang}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-xl max-w-sm leading-relaxed text-muted-foreground"
            >
              {L.waiting}
            </motion.p>
          )}
        </div>
      </div>

      {/* INPUT: when the half is short, only the check result shrinks (and
          scrolls inside), so the text field and the buttons stay on screen. */}
      <div
        lang={uiLang}
        className="min-h-0 rounded-3xl bg-card p-4 flex flex-col gap-3 max-sm:p-3 max-sm:gap-2 shadow-[0_1px_3px_hsl(215_25%_15%/0.06)]"
      >
        {!SR && <p className="text-sm text-muted-foreground">{L.noSpeech}</p>}
        <label
          htmlFor={`draft-${side}`}
          className="text-sm font-medium text-muted-foreground max-sm:sr-only"
        >
          {L.message} · {isTop ? '1' : '2'}
        </label>
        <textarea
          ref={draftFieldRef}
          id={`draft-${side}`}
          lang={languageTag(lang?.code)}
          data-testid={`input-draft-${side}`}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder={listening ? L.listening + '...' : L.placeholder}
          rows={2}
          className="shrink-0 w-full max-sm:h-7 max-sm:text-base max-sm:[scrollbar-width:none] resize-none rounded-md bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground text-xl leading-snug placeholder:text-muted-foreground"
        />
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
        {trimmed && (checking || upToDate || err) && (
          <div className="min-h-0 overflow-y-auto rounded-2xl bg-[hsl(var(--acc-soft))] px-4 py-3 max-sm:px-3 max-sm:py-2">
            {err === 'full' ? (
              <div
                lang={uiLang}
                role="alert"
                data-testid={`alert-full-${side}`}
                className="flex flex-col items-start gap-2 text-sm mt-1"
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
                className="flex flex-wrap items-center gap-2 text-sm mt-1"
              >
                <AlertCircle className="size-4" />
                <span>
                  {err === 'key'
                    ? L.keyMissing
                    : err === 'rate'
                      ? L.rateLimited
                      : err === 'save'
                        ? L.saveFailed
                        : L.serverFailed}
                </span>
                {(err === 'save' || err === 'fail') && (
                  <button
                    data-testid={`button-retry-${side}`}
                    onClick={retry}
                    className="h-9 px-3 rounded-full bg-card inline-flex items-center gap-1"
                  >
                    <RotateCw className="size-3.5" />
                    {L.retry}
                  </button>
                )}
              </div>
            ) : upToDate && checked ? (
              <>
                <div className="text-xs font-medium text-muted-foreground">
                  {L.understood}
                </div>
                <p
                  lang={languageTag(lang?.code)}
                  data-testid={`text-back-translation-${side}`}
                  className="mt-1 text-lg"
                >
                  {checked.back}
                </p>
                <div className="mt-3 max-sm:mt-1.5 text-xs font-medium text-muted-foreground">
                  {L.preview}
                </div>
                <p
                  lang={languageTag(checked.targetLang)}
                  data-testid={`text-preview-${side}`}
                  className="mt-1 text-sm text-muted-foreground"
                >
                  {checked.text}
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
        <div className="shrink-0 flex items-center gap-2">
          {SR && (
            <button
              data-testid={`button-mic-${side}`}
              onClick={() =>
                listening ? setListeningSide(null) : startListening()
              }
              aria-label={listening ? L.stop : L.speak}
              className={cn(
                'relative shrink-0 whitespace-nowrap h-14 max-sm:h-12 pl-4 pr-4 rounded-full inline-flex items-center gap-2 font-semibold transition-transform active:scale-95',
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
              <span className="relative inline-flex items-center gap-2">
                {listening ? (
                  <Square className="size-4 fill-current" />
                ) : (
                  <Mic className="size-5" />
                )}
                {/* Icon only on phones, like the clear button, so the longest
                    check label fits; the name stays in aria-label. */}
                <span className="max-sm:hidden">
                  {listening ? L.stop : L.speak}
                </span>
              </span>
            </button>
          )}
          <div className="flex-1" />
          <button
            data-testid={`button-clear-${side}`}
            onClick={clear}
            disabled={!draft}
            aria-label={L.clear}
            className="h-12 min-w-12 max-sm:h-11 max-sm:min-w-11 justify-center px-2 shrink-0 whitespace-nowrap rounded-full inline-flex items-center gap-1 text-sm text-muted-foreground disabled:opacity-30"
          >
            <X className="size-4" />{' '}
            <span className="max-sm:hidden">{L.clear}</span>
          </button>
          {upToDate ? (
            <button
              data-testid={`button-approve-${side}`}
              onClick={primary}
              disabled={!canSend}
              className="h-14 max-sm:h-12 px-5 shrink-0 whitespace-nowrap rounded-full inline-flex items-center gap-2 text-base font-semibold bg-foreground text-background transition-all disabled:opacity-20 active:scale-95"
            >
              <Check className="size-5" /> {L.approve}
            </button>
          ) : (
            <button
              data-testid={`button-check-${side}`}
              onClick={primary}
              disabled={!canCheck}
              className="h-14 max-sm:h-12 px-5 shrink-0 whitespace-nowrap rounded-full inline-flex items-center gap-2 text-base font-semibold bg-foreground text-background transition-all disabled:opacity-20 active:scale-95"
            >
              <Languages className="size-5" /> {L.check}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
