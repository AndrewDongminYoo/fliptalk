import { motion } from 'framer-motion';
import { format } from 'date-fns';
import type { Message } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';
import { labelsFor, languageTag } from '@/lib/i18n';

export function Transcript({ messages }: { messages: Message[] }) {
  if (!messages.length) {
    return (
      <div lang="ko" className="py-14 text-center">
        <div className="mx-auto mb-4 flex justify-center gap-2">
          <span className="size-3 rounded-full bg-[hsl(var(--top))]" />
          <span className="size-3 rounded-full bg-[hsl(var(--bottom))]" />
        </div>
        <p className="font-display text-lg">아직 전달된 말이 없어요</p>
        <p className="text-sm text-muted-foreground mt-1">
          승인한 말만 이곳에 남습니다.
        </p>
      </div>
    );
  }
  return (
    <>
      <p
        lang="ko"
        data-testid="machine-translation-notice"
        className="mb-3 text-sm text-muted-foreground"
      >
        {labelsFor('KO').machineTranslated}
      </p>
      <ol lang="ko" className="flex flex-col gap-3">
        {messages.map((m, i) => {
          const top = m.speaker === 'top';
          return (
            <motion.li
              key={m.id}
              data-testid={`row-message-${m.id}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.05, 0.6), duration: 0.4 }}
              className={cn(
                'max-w-[88%] rounded-2xl px-4 py-3',
                top
                  ? 'self-start bg-[hsl(var(--top-soft))] text-[hsl(222_45%_32%)] rounded-tl-sm'
                  : 'self-end bg-[hsl(var(--bottom-soft))] text-[hsl(12_55%_32%)] rounded-tr-sm',
              )}
            >
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em]">
                <span>
                  {top ? '맞은편 사람' : '이쪽 사람'} · {m.sourceLang} →{' '}
                  {m.targetLang}
                </span>
                <span>{format(new Date(m.createdAt), 'HH:mm')}</span>
              </div>
              <p lang={languageTag(m.sourceLang)} className="mt-1 text-base">
                {m.originalText}
              </p>
              <p
                lang={languageTag(m.targetLang)}
                className="mt-1 text-lg font-semibold leading-snug"
              >
                {m.translatedText}
              </p>
            </motion.li>
          );
        })}
      </ol>
    </>
  );
}
