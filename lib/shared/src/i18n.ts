import { additionalLabels } from './i18n/additional-labels.ts';
import { soloLabels, type SoloLabels } from './i18n/solo-labels.ts';

export type Labels = {
  speak: string;
  stop: string;
  approve: string;
  clear: string;
  waiting: string;
  placeholder: string;
  listening: string;
  translating: string;
  check: string;
  keyboard: string;
  play: string;
  understood: string;
  micTakenOver: string;
  noSpeech: string;
  sent: string;
  connectionFailed: string;
  conversationFull: string;
  startNewAndSend: string;
  micBlocked: string;
  micFailed: string;
  keyMissing: string;
  saveFailed: string;
  serverFailed: string;
  rateLimited: string;
  retry: string;
};

const MAP: Record<string, Labels> = {
  KO: {
    speak: '말하기',
    stop: '멈춤',
    approve: '보내기',
    clear: '지우기',
    waiting: '상대방이 말하면 여기에 번역되어 나타납니다',
    placeholder: '하고 싶은 말을 입력하거나 말해 보세요',
    listening: '듣고 있어요',
    translating: '번역 중',
    check: '확인',
    keyboard: '직접 입력',
    play: '다시 듣기',
    understood: '번역기가 이해한 뜻',
    micTakenOver: '상대방이 말하기를 시작해서 마이크가 꺼졌어요',
    noSpeech: '이 브라우저는 음성 인식을 지원하지 않아요. 직접 입력해 주세요.',
    sent: '보냈어요',
    connectionFailed:
      '번역 서비스에 연결하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.',
    conversationFull:
      '이 대화는 메시지가 500개로 가득 찼어요. 새 대화에서 이어서 보낼 수 있어요.',
    startNewAndSend: '새 대화로 보내기',
    micBlocked:
      '마이크 사용이 차단되어 있어요. 브라우저 설정에서 허용하거나, 직접 입력해 주세요.',
    micFailed:
      '음성 입력에 문제가 생겼어요. 다시 시도하거나 직접 입력해 주세요.',
    keyMissing: '번역 키가 아직 연결되지 않았어요',
    saveFailed: '저장하지 못했어요',
    serverFailed: '번역 서비스에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.',
    rateLimited: '요청이 너무 많아요. 1분쯤 기다린 뒤 다시 확인해 주세요.',
    retry: '다시 시도',
  },
  EN: {
    speak: 'Speak',
    stop: 'Stop',
    approve: 'Send',
    clear: 'Clear',
    waiting: 'When they speak, their words appear here in your language',
    placeholder: 'Type or speak what you want to say',
    listening: 'Listening',
    translating: 'Translating',
    check: 'Check',
    keyboard: 'Type instead',
    play: 'Play again',
    understood: 'What the translator understood',
    micTakenOver:
      'The microphone stopped because the other person started speaking',
    noSpeech:
      "Voice input isn't supported in this browser. Please type instead.",
    sent: 'Message sent',
    connectionFailed:
      "Couldn't reach the translation service. Check the connection and try again.",
    conversationFull:
      'This conversation is full (500 messages). Continue in a new one to send this.',
    startNewAndSend: 'Send in new conversation',
    micBlocked:
      'The microphone is blocked. Allow it in your browser settings, or type instead.',
    micFailed: 'Voice input ran into a problem. Try again, or type instead.',
    keyMissing: "The translation key isn't connected yet",
    saveFailed: "Couldn't save the message",
    serverFailed:
      'The translation service had a problem. Please try again shortly.',
    rateLimited:
      'Too many requests. Please wait about a minute, then check again.',
    retry: 'Try again',
  },
  JA: {
    speak: '話す',
    stop: '停止',
    approve: '送る',
    clear: '消す',
    waiting: '相手が話すと、ここに翻訳が表示されます',
    placeholder: '伝えたいことを入力するか話してください',
    listening: '聞いています',
    translating: '翻訳中',
    check: '確認',
    keyboard: '文字で入力',
    play: 'もう一度聞く',
    understood: '翻訳機が理解した意味',
    micTakenOver: '相手が話し始めたため、マイクが止まりました',
    noSpeech: 'このブラウザは音声入力に対応していません。入力してください。',
    sent: '送信しました',
    connectionFailed:
      '翻訳サービスに接続できませんでした。接続を確認して再試行してください。',
    conversationFull:
      'この会話はメッセージが500件に達しました。新しい会話で送信できます。',
    startNewAndSend: '新しい会話で送る',
    micBlocked:
      'マイクがブロックされています。ブラウザの設定で許可するか、入力してください。',
    micFailed:
      '音声入力で問題が発生しました。もう一度試すか、入力してください。',
    keyMissing: '翻訳キーがまだ接続されていません',
    saveFailed: '保存できませんでした',
    serverFailed:
      '翻訳サービスで問題が発生しました。少し待って再試行してください。',
    rateLimited:
      'リクエストが多すぎます。1分ほど待ってから、もう一度確認してください。',
    retry: '再試行',
  },
  ZH: {
    speak: '说话',
    stop: '停止',
    approve: '发送',
    clear: '清除',
    waiting: '对方说话后，翻译会显示在这里',
    placeholder: '输入或说出你想说的话',
    listening: '正在聆听',
    translating: '翻译中',
    check: '检查',
    keyboard: '改用打字',
    play: '再听一遍',
    understood: '翻译器理解的意思',
    micTakenOver: '对方开始说话，麦克风已关闭',
    noSpeech: '此浏览器不支持语音输入，请直接输入。',
    sent: '已发送',
    connectionFailed: '无法连接翻译服务。请检查连接后重试。',
    conversationFull: '此对话已满（500 条消息）。可在新对话中继续发送。',
    startNewAndSend: '在新对话中发送',
    micBlocked: '麦克风已被阻止。请在浏览器设置中允许，或直接输入。',
    micFailed: '语音输入出现问题。请重试，或直接输入。',
    keyMissing: '翻译密钥尚未连接',
    saveFailed: '无法保存',
    serverFailed: '翻译服务出现问题。请稍后重试。',
    rateLimited: '请求过多。请等待约一分钟后再检查。',
    retry: '重试',
  },
  ES: {
    speak: 'Hablar',
    stop: 'Parar',
    approve: 'Enviar',
    clear: 'Borrar',
    waiting: 'Cuando hablen, sus palabras aparecerán aquí',
    placeholder: 'Escribe o di lo que quieres decir',
    listening: 'Escuchando',
    translating: 'Traduciendo',
    check: 'Revisar',
    keyboard: 'Escribir en su lugar',
    play: 'Escuchar de nuevo',
    understood: 'Lo que entendió el traductor',
    micTakenOver:
      'El micrófono se detuvo porque la otra persona empezó a hablar',
    noSpeech: 'Este navegador no admite voz. Escribe, por favor.',
    sent: 'Mensaje enviado',
    connectionFailed:
      'No se pudo conectar con el servicio de traducción. Comprueba la conexión y reintenta.',
    conversationFull:
      'Esta conversación está llena (500 mensajes). Continúa en una nueva para enviarlo.',
    startNewAndSend: 'Enviar en nueva conversación',
    micBlocked:
      'El micrófono está bloqueado. Permítelo en el navegador o escribe, por favor.',
    micFailed:
      'Hubo un problema con la entrada de voz. Inténtalo de nuevo o escribe.',
    keyMissing: 'La clave de traducción aún no está conectada',
    saveFailed: 'No se pudo guardar',
    serverFailed:
      'Hubo un problema con el servicio de traducción. Reintenta en unos instantes.',
    rateLimited: 'Demasiadas solicitudes. Espera un minuto y vuelve a revisar.',
    retry: 'Reintentar',
  },
  FR: {
    speak: 'Parler',
    stop: 'Arrêter',
    approve: 'Envoyer',
    clear: 'Effacer',
    waiting: "Quand l'autre parle, ses mots apparaissent ici",
    placeholder: 'Écrivez ou dites ce que vous voulez dire',
    listening: "J'écoute",
    translating: 'Traduction',
    check: 'Vérifier',
    keyboard: 'Écrire plutôt',
    play: 'Réécouter',
    understood: 'Ce que le traducteur a compris',
    micTakenOver:
      "Le micro s'est arrêté, car l'autre personne a commencé à parler",
    noSpeech:
      "La voix n'est pas prise en charge ici. Écrivez, s'il vous plaît.",
    sent: 'Message envoyé',
    connectionFailed:
      'Connexion au service de traduction impossible. Vérifiez la connexion et réessayez.',
    conversationFull:
      "Cette conversation est pleine (500 messages). Continuez dans une nouvelle pour l'envoyer.",
    startNewAndSend: 'Envoyer dans une nouvelle',
    micBlocked:
      'Le micro est bloqué. Autorisez-le dans le navigateur, ou écrivez plutôt.',
    micFailed:
      'La saisie vocale a rencontré un problème. Réessayez, ou écrivez plutôt.',
    keyMissing: "La clé de traduction n'est pas encore connectée",
    saveFailed: "Impossible d'enregistrer",
    serverFailed:
      'Le service de traduction a rencontré un problème. Réessayez dans un instant.',
    rateLimited:
      'Trop de demandes. Patientez environ une minute, puis vérifiez à nouveau.',
    retry: 'Réessayer',
  },
  DE: {
    speak: 'Sprechen',
    stop: 'Stopp',
    approve: 'Senden',
    clear: 'Löschen',
    waiting: 'Wenn Ihr Gegenüber spricht, erscheint es hier',
    placeholder: 'Tippen oder sprechen Sie',
    listening: 'Hört zu',
    translating: 'Übersetzt',
    check: 'Prüfen',
    keyboard: 'Stattdessen tippen',
    play: 'Nochmal anhören',
    understood: 'So hat der Übersetzer es verstanden',
    micTakenOver:
      'Das Mikrofon wurde gestoppt, weil Ihr Gegenüber zu sprechen begann',
    noSpeech: 'Spracheingabe wird nicht unterstützt. Bitte tippen.',
    sent: 'Nachricht gesendet',
    connectionFailed:
      'Der Übersetzungsdienst ist nicht erreichbar. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    conversationFull:
      'Dieses Gespräch ist voll (500 Nachrichten). Senden Sie es in einem neuen Gespräch.',
    startNewAndSend: 'In neuem Gespräch senden',
    micBlocked:
      'Das Mikrofon ist blockiert. Erlauben Sie es im Browser oder tippen Sie.',
    micFailed:
      'Bei der Spracheingabe ist ein Fehler aufgetreten. Versuchen Sie es erneut oder tippen Sie.',
    keyMissing: 'Der Übersetzungsschlüssel ist noch nicht verbunden',
    saveFailed: 'Speichern fehlgeschlagen',
    serverFailed:
      'Beim Übersetzungsdienst ist ein Problem aufgetreten. Versuchen Sie es gleich erneut.',
    rateLimited:
      'Zu viele Anfragen. Bitte etwa eine Minute warten und erneut prüfen.',
    retry: 'Erneut versuchen',
  },
  ...additionalLabels,
};

const CONTROL_LABELS: Record<string, [string, string]> = {
  KO: ['언어', '전달할 말'],
  EN: ['Language', 'Your message'],
  JA: ['言語', '伝えたいこと'],
  ZH: ['语言', '你想说的话'],
  ES: ['Idioma', 'Tu mensaje'],
  FR: ['Langue', 'Votre message'],
  DE: ['Sprache', 'Ihre Nachricht'],
  'ZH-HANT': ['語言', '你想說的話'],
  IT: ['Lingua', 'Il tuo messaggio'],
  PT: ['Idioma', 'Sua mensagem'],
  'PT-PT': ['Idioma', 'A sua mensagem'],
  RU: ['Язык', 'Ваше сообщение'],
  ID: ['Bahasa', 'Pesan Anda'],
  TR: ['Dil', 'Mesajınız'],
  NL: ['Taal', 'Uw bericht'],
  PL: ['Język', 'Twoja wiadomość'],
  UK: ['Мова', 'Ваше повідомлення'],
  AR: ['اللغة', 'رسالتك'],
  SV: ['Språk', 'Ditt meddelande'],
};

/**
 * Notice shown with translated text. Microsoft Product Terms require a
 * reasonably prominent notice that the text was automatically translated by
 * the service; the product name stays untranslated.
 */
const MACHINE_TRANSLATED: Record<string, string> = {
  KO: 'Microsoft Translator가 자동으로 번역했어요',
  EN: 'Automatically translated by Microsoft Translator',
  JA: 'Microsoft Translator による自動翻訳',
  ZH: '由 Microsoft Translator 自动翻译',
  ES: 'Traducido automáticamente por Microsoft Translator',
  FR: 'Traduit automatiquement par Microsoft Translator',
  DE: 'Automatisch übersetzt von Microsoft Translator',
  'ZH-HANT': '由 Microsoft Translator 自動翻譯',
  IT: 'Tradotto automaticamente da Microsoft Translator',
  PT: 'Traduzido automaticamente pelo Microsoft Translator',
  'PT-PT': 'Traduzido automaticamente pelo Microsoft Translator',
  RU: 'Автоматический перевод: Microsoft Translator',
  ID: 'Diterjemahkan otomatis oleh Microsoft Translator',
  TR: 'Microsoft Translator tarafından otomatik çevrildi',
  NL: 'Automatisch vertaald door Microsoft Translator',
  PL: 'Przetłumaczono automatycznie przez Microsoft Translator',
  UK: 'Автоматичний переклад: Microsoft Translator',
  AR: 'ترجمة آلية بواسطة Microsoft Translator',
  SV: 'Automatiskt översatt av Microsoft Translator',
};

/** All selectable locales have catalogs. Unknown/absent codes use English. */
function labelsKey(code: string | undefined): string {
  const normalized = (code ?? 'EN').toUpperCase();
  if (Object.hasOwn(MAP, normalized)) return normalized;
  const base = normalized.split('-')[0];
  return Object.hasOwn(MAP, base) ? base : 'EN';
}

/** App language codes are BCP 47 tags with noncanonical casing. */
export function languageTag(code: string | undefined): string {
  if (!code) return 'und';
  try {
    return Intl.getCanonicalLocales(code)[0] ?? 'und';
  } catch {
    return 'und';
  }
}

/** Reports the language actually used for labels, including script/region. */
export function labelsLanguageTag(code: string | undefined): string {
  const key = labelsKey(code);
  if (key === 'ZH') return 'zh-Hans';
  if (key === 'PT') return 'pt-BR';
  return languageTag(key);
}

export function languageDirection(code: string | undefined): 'rtl' | 'ltr' {
  return code?.split('-')[0].toUpperCase() === 'AR' ? 'rtl' : 'ltr';
}

export function labelsFor(code: string | undefined): Labels &
  SoloLabels & {
    language: string;
    message: string;
    machineTranslated: string;
  } {
  const key = labelsKey(code);
  const [language, message] = CONTROL_LABELS[key];
  const machineTranslated = MACHINE_TRANSLATED[key];
  return {
    ...MAP[key],
    ...soloLabels[key],
    language,
    message,
    machineTranslated,
  };
}
