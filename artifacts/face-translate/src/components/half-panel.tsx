import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Mic, Square, Check, X, Pencil, AlertCircle, RotateCw } from "lucide-react";
import { useTranslateText } from "@workspace/api-client-react";
import type { Language, Message } from "@workspace/api-client-react";
import { labelsFor } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Side = "top" | "bottom";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
function getSR(): Rec | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as Rec | null;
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
  onApprove: (original: string, translated: string) => Promise<void>;
  translationReady: boolean;
}) {
  const { side, lang, otherLang, incoming, listeningSide, setListeningSide } = props;
  const L = labelsFor(lang?.code);
  const isTop = side === "top";
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<{ forText: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const translate = useTranslateText();
  const mutateRef = useRef(translate.mutateAsync);
  mutateRef.current = translate.mutateAsync;
  const reqId = useRef(0);
  const recRef = useRef<Rec | null>(null);
  const SR = getSR();
  const listening = listeningSide === side;

  const trimmed = draft.trim();
  useEffect(() => {
    setErr(null);
    if (!trimmed || !lang || !otherLang) { setPreview(null); return; }
    const id = ++reqId.current;
    const t = setTimeout(() => {
      mutateRef.current({ data: { text: trimmed, sourceLang: lang.code, targetLang: otherLang.code } })
        .then((r) => { if (id === reqId.current) setPreview({ forText: trimmed, text: r.translatedText }); })
        .catch((e: { status?: number }) => {
          if (id !== reqId.current) return;
          setErr(e?.status === 503 ? "key" : "fail");
        });
    }, 400);
    return () => clearTimeout(t);
  }, [trimmed, lang, otherLang, retryTick]);

  useEffect(() => {
    if (!listening && recRef.current) { try { recRef.current.stop(); } catch { /* noop */ } recRef.current = null; }
  }, [listening]);
  useEffect(() => () => { try { recRef.current?.stop(); } catch { /* noop */ } }, []);

  const startListening = () => {
    if (!SR || !lang) return;
    const rec = new SR();
    rec.lang = lang.speechLocale;
    rec.interimResults = true;
    rec.continuous = true;
    const base = draft.trim() ? draft.trim() + " " : "";
    rec.onresult = (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      let s = "";
      for (let i = 0; i < ev.results.length; i++) s += ev.results[i][0].transcript;
      setDraft(base + s);
    };
    rec.onend = () => { if (recRef.current === rec) { recRef.current = null; setListeningSide(null); } };
    rec.onerror = () => { if (recRef.current === rec) { recRef.current = null; setListeningSide(null); } };
    recRef.current = rec;
    setListeningSide(side);
    try { rec.start(); } catch { setListeningSide(null); }
  };

  const upToDate = !!preview && preview.forText === trimmed && !!trimmed;
  const canSend = upToDate && !sending && props.translationReady;

  const send = async () => {
    if (!canSend || !preview) return;
    setSending(true);
    setListeningSide(null);
    try {
      await props.onApprove(trimmed, preview.text);
      reqId.current++;
      setDraft(""); setPreview(null);
    } catch { setErr("save"); }
    finally { setSending(false); }
  };

  const clear = () => { setListeningSide(null); reqId.current++; setDraft(""); setPreview(null); setErr(null); };

  const tone = isTop
    ? { bg: "bg-[hsl(var(--ink))] text-[hsl(40_40%_94%)]", soft: "bg-white/[0.07] border-white/10", muted: "text-[hsl(186_20%_72%)]", accent: "bg-[hsl(42_80%_62%)] text-[hsl(186_52%_14%)]", ring: "bg-[hsl(42_80%_62%)]" }
    : { bg: "bg-[hsl(var(--paper))] text-[hsl(200_30%_14%)]", soft: "bg-[hsl(18_60%_90%)]/70 border-[hsl(14_40%_80%)]", muted: "text-[hsl(200_10%_40%)]", accent: "bg-[hsl(var(--clay))] text-[hsl(40_40%_97%)]", ring: "bg-[hsl(var(--clay))]" };

  return (
    <section
      data-testid={`half-${side}`}
      className={cn("relative flex-1 min-h-0 flex flex-col px-5 sm:px-10 pt-4 pb-5 gap-3 overflow-hidden", tone.bg, isTop && "rotate-180")}
    >
      <header className="flex items-center justify-between gap-3">
        <span className={cn("text-[11px] tracking-[0.18em] uppercase font-mono", tone.muted)}>{L.theySaid}</span>
        <select
          data-testid={`select-lang-${side}`}
          value={lang?.code ?? ""}
          onChange={(e) => props.onLangChange(e.target.value)}
          className={cn("rounded-full border px-3 py-1.5 text-sm bg-transparent outline-none", tone.soft)}
        >
          {props.languages.map((l) => (
            <option key={l.code} value={l.code} className="text-black">{l.nativeName}</option>
          ))}
        </select>
      </header>

      {/* OUTPUT */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {incoming ? (
            <motion.div
              key={incoming.id}
              initial={{ opacity: 0, y: -60, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.7, ease: [0.2, 0.7, 0.2, 1] }}
            >
              <p data-testid={`text-output-${side}`} className="font-display text-[clamp(1.7rem,6vw,3.2rem)] leading-[1.18] font-bold">
                {incoming.translatedText}
              </p>
              <p className={cn("mt-2 text-sm", tone.muted)}>{incoming.originalText}</p>
            </motion.div>
          ) : (
            <motion.p key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={cn("font-display text-xl max-w-sm leading-relaxed", tone.muted)}>
              {L.waiting}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* INPUT */}
      <div className={cn("rounded-2xl border p-3 sm:p-4 flex flex-col gap-2", tone.soft)}>
        {!SR && <p className={cn("text-xs", tone.muted)}>{L.noSpeech}</p>}
        <div className="flex items-start gap-3">
          {SR && (
            <button
              data-testid={`button-mic-${side}`}
              onClick={() => (listening ? setListeningSide(null) : startListening())}
              aria-label={listening ? L.stop : L.speak}
              className={cn("relative shrink-0 size-14 rounded-full grid place-items-center transition-transform active:scale-95", tone.accent)}
            >
              {listening && (<><span className={cn("mic-ring absolute inset-0 rounded-full", tone.ring)} /><span className={cn("mic-ring d2 absolute inset-0 rounded-full", tone.ring)} /></>)}
              <span className="relative">{listening ? <Square className="size-5 fill-current" /> : <Mic className="size-6" />}</span>
            </button>
          )}
          <div className="flex-1 min-w-0">
            <textarea
              data-testid={`input-draft-${side}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={listening ? L.listening + "..." : L.placeholder}
              rows={2}
              className="w-full resize-none bg-transparent outline-none text-lg leading-snug placeholder:opacity-50"
            />
            <div className={cn("text-[11px] tracking-wide flex items-center gap-1", tone.muted)}>
              <Pencil className="size-3" /> {listening ? L.listening : L.edit}
            </div>
          </div>
        </div>
        {trimmed && (
          <div className="border-t border-current/10 pt-2">
            <div className={cn("text-[11px] font-mono uppercase tracking-[0.14em]", tone.muted)}>{L.preview}</div>
            {err ? (
              <div className="flex items-center gap-2 text-sm mt-1">
                <AlertCircle className="size-4" />
                <span>{err === "key" ? "DeepL 키가 아직 연결되지 않았어요" : err === "save" ? "저장하지 못했어요" : "번역 서버 응답이 없어요"}</span>
                {err !== "key" && (
                  <button data-testid={`button-retry-${side}`} onClick={() => setRetryTick((t) => t + 1)} className="underline inline-flex items-center gap-1"><RotateCw className="size-3" />재시도</button>
                )}
              </div>
            ) : (
              <p data-testid={`text-preview-${side}`} className={cn("mt-1 text-base transition-opacity", upToDate ? "opacity-100" : "opacity-45")}>
                {preview?.text ?? L.translating + "..."}
              </p>
            )}
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <button data-testid={`button-clear-${side}`} onClick={clear} disabled={!draft} className="inline-flex items-center gap-1 px-3 py-2 rounded-full text-sm disabled:opacity-30">
            <X className="size-4" /> {L.clear}
          </button>
          <button
            data-testid={`button-approve-${side}`}
            onClick={send}
            disabled={!canSend}
            className={cn("inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-sm font-semibold transition-all disabled:opacity-30 active:scale-95", tone.accent)}
          >
            <Check className="size-4" /> {L.approve}
          </button>
        </div>
      </div>
    </section>
  );
}
