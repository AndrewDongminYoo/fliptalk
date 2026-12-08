import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Square, Volume2 } from 'lucide-react';
import type { Language, Message } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';
import {
  labelsFor,
  labelsLanguageTag,
  languageDirection,
  languageTag,
} from '@/lib/i18n';

export type OnePersonThreadProps = {
  messages: Message[];
  ownerLanguage: string | undefined;
  languages: Language[];
  playingId: number | null;
  onPlay: (message: Message) => void;
  onStop: () => void;
  notice: string | null;
};

export function OnePersonThread({
  messages,
  ownerLanguage,
  languages,
  playingId,
  onPlay,
  onStop,
  notice,
}: OnePersonThreadProps) {
  const L = labelsFor(ownerLanguage);
  const uiLang = labelsLanguageTag(ownerLanguage);
  const uiDir = languageDirection(ownerLanguage);
  const nameOf = (code: string) =>
    languages.find((l) => l.code === code)?.nativeName ?? code;
  const listRef = useRef<HTMLOListElement>(null);
  const lastId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lastId]);

  return (
    <section
      data-testid="one-person-thread"
      lang={uiLang}
      dir={uiDir}
      className="flex flex-1 min-h-0 flex-col bg-background"
    >
      <AnimatePresence>
        {notice && (
          <motion.p
            role="status"
            aria-live="polite"
            data-testid="text-solo-notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mx-4 mt-3 rounded-xl border border-[hsl(var(--destructive)/0.25)] bg-[hsl(var(--destructive)/0.07)] px-4 py-2.5 text-sm text-[hsl(var(--destructive))]"
          >
            {notice}
          </motion.p>
        )}
      </AnimatePresence>
      {messages.length > 0 && (
        <p
          data-testid="machine-translation-notice"
          className="mx-4 mt-3 shrink-0 text-sm text-muted-foreground"
        >
          {L.machineTranslated}
        </p>
      )}
      <ol
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-5"
      >
        {messages.map((m, i) => {
          const top = m.speaker === 'top';
          const playing = playingId === m.id;
          return (
            <motion.li
              key={m.id}
              data-testid={`solo-message-${m.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.04, 0.4), duration: 0.35 }}
              className={cn(
                'relative shrink-0 overflow-hidden rounded-2xl border bg-card ps-5 pe-3 py-4 transition-shadow',
                playing
                  ? 'shadow-[0_6px_24px_-10px_hsl(var(--foreground)/0.35)]'
                  : 'shadow-none',
                top
                  ? 'border-[hsl(var(--top)/0.22)]'
                  : 'border-[hsl(var(--bottom)/0.22)]',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'absolute inset-y-0 start-0 w-1.5',
                  top ? 'bg-[hsl(var(--top))]' : 'bg-[hsl(var(--bottom))]',
                )}
              />
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p
                    lang={languageTag(m.targetLang)}
                    dir={languageDirection(m.targetLang)}
                    className="font-display text-2xl font-semibold leading-snug text-foreground break-words"
                  >
                    {m.translatedText}
                  </p>
                  <p
                    lang={languageTag(m.sourceLang)}
                    dir={languageDirection(m.sourceLang)}
                    className="mt-2 text-sm leading-relaxed text-muted-foreground break-words"
                  >
                    {m.originalText}
                  </p>
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    <span dir="auto">{nameOf(m.sourceLang)}</span>
                    {' → '}
                    <span dir="auto">{nameOf(m.targetLang)}</span>
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  data-testid={`solo-play-${m.id}`}
                  aria-label={playing ? L.stop : L.play}
                  aria-pressed={playing}
                  onClick={() => (playing ? onStop() : onPlay(m))}
                  className={cn(
                    'relative grid size-12 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    top
                      ? playing
                        ? 'bg-[hsl(var(--top-active))] text-white'
                        : 'bg-[hsl(var(--top-soft))] text-[hsl(var(--top-active))] hover:bg-[hsl(var(--top)/0.18)]'
                      : playing
                        ? 'bg-[hsl(var(--bottom-active))] text-white'
                        : 'bg-[hsl(var(--bottom-soft))] text-[hsl(var(--bottom-active))] hover:bg-[hsl(var(--bottom)/0.18)]',
                  )}
                >
                  {playing && (
                    <span
                      aria-hidden
                      className={cn(
                        'mic-ring absolute inset-0 rounded-full',
                        top
                          ? 'bg-[hsl(var(--top))]'
                          : 'bg-[hsl(var(--bottom))]',
                      )}
                    />
                  )}
                  {playing ? (
                    <Square className="relative size-4 fill-current" />
                  ) : (
                    <Volume2 className="relative size-5" />
                  )}
                </motion.button>
              </div>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}
