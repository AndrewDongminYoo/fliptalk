import { trackEvent } from '@/lib/analytics';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Mic,
  Square,
  Check,
  X,
  AlertCircle,
  RotateCw,
  Plus,
} from 'lucide-react';
import { useTranslateText } from '@workspace/api-client-react';
import type { Language, Message } from '@workspace/api-client-react';
import { labelsFor, labelsLanguageTag, languageTag } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Side = 'top' | 'bottom';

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
  incoming: Message | null;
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
  const L = labelsFor(lang?.code);
  const uiLang = labelsLanguageTag(lang?.code);
  const isTop = side === 'top';
  const [draft, setDraft] = useState('');
  const [preview, setPreview] = useState<{
    forText: string;
    text: string;
    targetLang: string;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const translate = useTranslateText();
  const mutateRef = useRef(translate.mutateAsync);
  mutateRef.current = translate.mutateAsync;
  const reqId = useRef(0);
  const recRef = useRef<Rec | null>(null);
  const usedVoice = useRef(false);
  const SR = getSR();
  const listening = listeningSide === side;

  const trimmed = draft.trim();
  useEffect(() => {
    setErr(null);
    if (!trimmed || !lang || !otherLang) {
      setPreview(null);
      return;
    }
    const id = ++reqId.current;
    const t = setTimeout(() => {
      mutateRef
        .current({
          data: {
            text: trimmed,
            sourceLang: lang.code,
            targetLang: otherLang.code,
          },
        })
        .then((r) => {
          if (id === reqId.current)
            setPreview({
              forText: trimmed,
              text: r.translatedText,
              targetLang: otherLang.code,
            });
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
          setErr(e?.status === 503 ? 'key' : 'fail');
        });
    }, 400);
    return () => clearTimeout(t);
  }, [trimmed, lang, otherLang, retryTick]);

  useEffect(() => {
    if (!listening && recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        /* noop */
      }
      recRef.current = null;
    }
  }, [listening]);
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
    rec.onerror = () => {
      if (recRef.current === rec) {
        recRef.current = null;
        setListeningSide(null);
      }
    };
    recRef.current = rec;
    setListeningSide(side);
    try {
      rec.start();
      usedVoice.current = true;
      trackEvent('voice_input_started', { side, language: lang.code });
    } catch {
      setListeningSide(null);
      trackEvent('voice_input_failed', { side, language: lang.code });
    }
  };

  const upToDate = !!preview && preview.forText === trimmed && !!trimmed;
  const canSend = upToDate && !sending && props.translationReady;

  const send = async () => {
    if (!canSend || !preview) return;
    setSending(true);
    setListeningSide(null);
    try {
      await props.onApprove(
        trimmed,
        preview.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setPreview(null);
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
    if (!preview || preview.forText !== trimmed || !trimmed || sending) return;
    setSending(true);
    setListeningSide(null);
    try {
      await props.onSendInNewConversation(
        trimmed,
        preview.text,
        usedVoice.current ? 'voice' : 'typed',
      );
      usedVoice.current = false;
      reqId.current++;
      setDraft('');
      setPreview(null);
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
    setListeningSide(null);
    reqId.current++;
    setDraft('');
    setPreview(null);
    setErr(null);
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
        'relative flex-1 min-h-0 flex flex-col px-5 sm:px-10 pt-4 pb-4 gap-3 overflow-hidden bg-background text-foreground',
        isTop && 'rotate-180',
      )}
    >
      <header lang={uiLang} className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="size-2 rounded-full bg-[hsl(var(--acc))]" />
          {L.theySaid}
        </span>
        <div className="flex flex-col items-end gap-1">
          <label
            htmlFor={`language-${side}`}
            className="text-xs font-medium text-muted-foreground"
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
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {incoming ? (
            <motion.div
              key={incoming.id}
              initial={{ opacity: 0, y: -40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.55, ease: [0.2, 0.7, 0.2, 1] }}
            >
              <p
                lang={languageTag(incoming.targetLang)}
                data-testid={`text-output-${side}`}
                className="font-display text-[clamp(2rem,7vw,3.75rem)] leading-[1.2] font-semibold"
              >
                {incoming.translatedText}
              </p>
              <p
                lang={languageTag(incoming.sourceLang)}
                className="mt-3 text-base text-muted-foreground"
              >
                {incoming.originalText}
              </p>
            </motion.div>
          ) : (
            <motion.p
              lang={uiLang}
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-xl max-w-sm leading-relaxed text-muted-foreground"
            >
              {L.waiting}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* INPUT */}
      <div
        lang={uiLang}
        className="rounded-3xl bg-card p-4 flex flex-col gap-3 shadow-[0_1px_3px_hsl(215_25%_15%/0.06)]"
      >
        {!SR && <p className="text-sm text-muted-foreground">{L.noSpeech}</p>}
        <label
          htmlFor={`draft-${side}`}
          className="text-sm font-medium text-muted-foreground"
        >
          {L.message} · {isTop ? '1' : '2'}
        </label>
        <textarea
          id={`draft-${side}`}
          lang={languageTag(lang?.code)}
          data-testid={`input-draft-${side}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={listening ? L.listening + '...' : L.placeholder}
          rows={2}
          className="w-full resize-none rounded-md bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground text-xl leading-snug placeholder:text-muted-foreground"
        />
        {trimmed && (
          <div className="rounded-2xl bg-[hsl(var(--acc-soft))] px-4 py-3">
            <div className="text-xs font-medium text-muted-foreground">
              {L.preview}
            </div>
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
                lang="ko"
                className="flex flex-wrap items-center gap-2 text-sm mt-1"
              >
                <AlertCircle className="size-4" />
                <span>
                  {err === 'key'
                    ? 'DeepL 키가 아직 연결되지 않았어요'
                    : err === 'save'
                      ? '저장하지 못했어요'
                      : '번역 서버 응답이 없어요'}
                </span>
                {err !== 'key' && (
                  <button
                    data-testid={`button-retry-${side}`}
                    onClick={() => setRetryTick((t) => t + 1)}
                    className="h-9 px-3 rounded-full bg-card inline-flex items-center gap-1"
                  >
                    <RotateCw className="size-3.5" />
                    재시도
                  </button>
                )}
              </div>
            ) : (
              <p
                lang={preview?.text ? languageTag(preview.targetLang) : uiLang}
                data-testid={`text-preview-${side}`}
                className="mt-1 text-lg"
              >
                {preview?.text ?? L.translating + '...'}
              </p>
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          {SR && (
            <button
              data-testid={`button-mic-${side}`}
              onClick={() =>
                listening ? setListeningSide(null) : startListening()
              }
              aria-label={listening ? L.stop : L.speak}
              className={cn(
                'relative shrink-0 whitespace-nowrap h-14 pl-4 pr-4 rounded-full inline-flex items-center gap-2 font-semibold transition-transform active:scale-95',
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
                {listening ? L.stop : L.speak}
              </span>
            </button>
          )}
          <div className="flex-1" />
          <button
            data-testid={`button-clear-${side}`}
            onClick={clear}
            disabled={!draft}
            aria-label={L.clear}
            className="h-12 min-w-12 justify-center px-2 shrink-0 whitespace-nowrap rounded-full inline-flex items-center gap-1 text-sm text-muted-foreground disabled:opacity-30"
          >
            <X className="size-4" />{' '}
            <span className="hidden min-[400px]:inline">{L.clear}</span>
          </button>
          <button
            data-testid={`button-approve-${side}`}
            onClick={send}
            disabled={!canSend}
            className="h-14 px-5 shrink-0 whitespace-nowrap rounded-full inline-flex items-center gap-2 text-base font-semibold bg-foreground text-background transition-all disabled:opacity-20 active:scale-95"
          >
            <Check className="size-5" /> {L.approve}
          </button>
        </div>
      </div>
    </section>
  );
}
