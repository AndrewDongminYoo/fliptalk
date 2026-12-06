/** One shared speech session: microphone activation also cancels pending voices. */
let generation = 0;
let finish: (() => void) | undefined;
let cancelWait: (() => void) | undefined;
let cancelMicrophone: (() => void) | undefined;

export function registerMicrophone(cancel: () => void) {
  cancelMicrophone = cancel;
}

export function stopSpeech() {
  generation++;
  cancelWait?.();
  cancelWait = undefined;
  finish?.();
  finish = undefined;
  window.speechSynthesis?.cancel();
}

export type SpeechFailure = 'unsupported' | 'no_voice' | 'error';

export async function speakTranslation(options: {
  text: string;
  locale: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: SpeechFailure) => void;
}) {
  stopSpeech();
  cancelMicrophone?.();
  cancelMicrophone = undefined;
  const token = generation;
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    options.onError?.('unsupported');
    return;
  }
  finish = options.onEnd;
  const matching = () => {
    const locale = options.locale.toLowerCase();
    const voices = synth.getVoices();
    return (
      voices.find((v) => v.lang.toLowerCase() === locale) ??
      voices.find((v) => {
        const candidate = v.lang.toLowerCase();
        if (candidate.split('-')[0] !== locale.split('-')[0]) return false;
        // Mandarin voices in another script are not interchangeable.
        if (locale.startsWith('zh')) {
          const traditional = (tag: string) => /(?:hant|tw|hk|mo)/.test(tag);
          return traditional(candidate) === traditional(locale);
        }
        return true;
      })
    );
  };
  let voice = matching();
  if (!voice) {
    // Some browsers populate voices only after the first getVoices call.
    await new Promise<void>((resolve) => {
      const changed = () => {
        if (matching()) done();
      };
      const done = () => {
        clearTimeout(timer);
        synth.removeEventListener('voiceschanged', changed);
        if (cancelWait === done) cancelWait = undefined;
        resolve();
      };
      const timer = setTimeout(done, 1500);
      cancelWait = done;
      synth.addEventListener('voiceschanged', changed);
      changed();
    });
    if (token !== generation) return;
    voice = matching();
  }
  if (!voice) {
    finish = undefined;
    options.onError?.('no_voice');
    return;
  }
  const utterance = new SpeechSynthesisUtterance(options.text);
  utterance.lang = options.locale;
  utterance.voice = voice;
  const end = () => {
    if (token !== generation) return;
    finish = undefined;
    options.onEnd?.();
  };
  utterance.onstart = () => {
    if (token === generation) options.onStart?.();
  };
  utterance.onend = end;
  utterance.onerror = () => {
    if (token !== generation) return;
    end();
    options.onError?.('error');
  };
  try {
    synth.speak(utterance);
  } catch {
    end();
    options.onError?.('error');
  }
}
