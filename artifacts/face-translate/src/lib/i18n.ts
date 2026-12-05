export type Labels = {
  speak: string;
  stop: string;
  approve: string;
  edit: string;
  clear: string;
  theySaid: string;
  preview: string;
  waiting: string;
  placeholder: string;
  listening: string;
  translating: string;
  check: string;
  understood: string;
  micTakenOver: string;
  noSpeech: string;
  original: string;
  conversationFull: string;
  startNewAndSend: string;
};

const MAP: Record<string, Labels> = {
  KO: {
    speak: '말하기',
    stop: '멈춤',
    approve: '전달하기',
    edit: '수정',
    clear: '지우기',
    theySaid: '상대방의 말',
    preview: '상대방에게 이렇게 보입니다',
    waiting: '상대방이 말하면 여기에 번역되어 나타납니다',
    placeholder: '하고 싶은 말을 입력하거나 말해 보세요',
    listening: '듣고 있어요',
    translating: '번역 중',
    check: '번역 확인',
    understood: '번역기가 이해한 뜻',
    micTakenOver: '상대방이 말하기를 시작해서 마이크가 꺼졌어요',
    noSpeech: '이 브라우저는 음성 인식을 지원하지 않아요. 직접 입력해 주세요.',
    original: '원문',
    conversationFull:
      '이 대화는 메시지가 500개로 가득 찼어요. 새 대화에서 이어서 보낼 수 있어요.',
    startNewAndSend: '새 대화로 보내기',
  },
  EN: {
    speak: 'Speak',
    stop: 'Stop',
    approve: 'Send',
    edit: 'Edit',
    clear: 'Clear',
    theySaid: 'They said',
    preview: 'This is what they will see',
    waiting: 'When they speak, their words appear here in your language',
    placeholder: 'Type or speak what you want to say',
    listening: 'Listening',
    translating: 'Translating',
    check: 'Check translation',
    understood: 'What the translator understood',
    micTakenOver:
      'The microphone stopped because the other person started speaking',
    noSpeech:
      "Voice input isn't supported in this browser. Please type instead.",
    original: 'Original',
    conversationFull:
      'This conversation is full (500 messages). Continue in a new one to send this.',
    startNewAndSend: 'Send in new conversation',
  },
  JA: {
    speak: '話す',
    stop: '停止',
    approve: '送る',
    edit: '編集',
    clear: '消す',
    theySaid: '相手の言葉',
    preview: '相手にはこう表示されます',
    waiting: '相手が話すと、ここに翻訳が表示されます',
    placeholder: '伝えたいことを入力するか話してください',
    listening: '聞いています',
    translating: '翻訳中',
    check: '翻訳を確認',
    understood: '翻訳機が理解した意味',
    micTakenOver: '相手が話し始めたため、マイクが止まりました',
    noSpeech: 'このブラウザは音声入力に対応していません。入力してください。',
    original: '原文',
    conversationFull:
      'この会話はメッセージが500件に達しました。新しい会話で送信できます。',
    startNewAndSend: '新しい会話で送る',
  },
  ZH: {
    speak: '说话',
    stop: '停止',
    approve: '发送',
    edit: '编辑',
    clear: '清除',
    theySaid: '对方说',
    preview: '对方将看到这段话',
    waiting: '对方说话后，翻译会显示在这里',
    placeholder: '输入或说出你想说的话',
    listening: '正在聆听',
    translating: '翻译中',
    check: '检查翻译',
    understood: '翻译器理解的意思',
    micTakenOver: '对方开始说话，麦克风已关闭',
    noSpeech: '此浏览器不支持语音输入，请直接输入。',
    original: '原文',
    conversationFull: '此对话已满（500 条消息）。可在新对话中继续发送。',
    startNewAndSend: '在新对话中发送',
  },
  ES: {
    speak: 'Hablar',
    stop: 'Parar',
    approve: 'Enviar',
    edit: 'Editar',
    clear: 'Borrar',
    theySaid: 'Te dijeron',
    preview: 'Esto es lo que verán',
    waiting: 'Cuando hablen, sus palabras aparecerán aquí',
    placeholder: 'Escribe o di lo que quieres decir',
    listening: 'Escuchando',
    translating: 'Traduciendo',
    check: 'Revisar traducción',
    understood: 'Lo que entendió el traductor',
    micTakenOver:
      'El micrófono se detuvo porque la otra persona empezó a hablar',
    noSpeech: 'Este navegador no admite voz. Escribe, por favor.',
    original: 'Original',
    conversationFull:
      'Esta conversación está llena (500 mensajes). Continúa en una nueva para enviarlo.',
    startNewAndSend: 'Enviar en nueva conversación',
  },
  FR: {
    speak: 'Parler',
    stop: 'Arrêter',
    approve: 'Envoyer',
    edit: 'Modifier',
    clear: 'Effacer',
    theySaid: 'On vous a dit',
    preview: "Voici ce qu'ils verront",
    waiting: "Quand l'autre parle, ses mots apparaissent ici",
    placeholder: 'Écrivez ou dites ce que vous voulez dire',
    listening: "J'écoute",
    translating: 'Traduction',
    check: 'Vérifier la traduction',
    understood: 'Ce que le traducteur a compris',
    micTakenOver:
      "Le micro s'est arrêté, car l'autre personne a commencé à parler",
    noSpeech:
      "La voix n'est pas prise en charge ici. Écrivez, s'il vous plaît.",
    original: 'Original',
    conversationFull:
      "Cette conversation est pleine (500 messages). Continuez dans une nouvelle pour l'envoyer.",
    startNewAndSend: 'Envoyer dans une nouvelle',
  },
  DE: {
    speak: 'Sprechen',
    stop: 'Stopp',
    approve: 'Senden',
    edit: 'Bearbeiten',
    clear: 'Löschen',
    theySaid: 'Gesagt wurde',
    preview: 'So sieht es Ihr Gegenüber',
    waiting: 'Wenn Ihr Gegenüber spricht, erscheint es hier',
    placeholder: 'Tippen oder sprechen Sie',
    listening: 'Hört zu',
    translating: 'Übersetzt',
    check: 'Übersetzung prüfen',
    understood: 'So hat der Übersetzer es verstanden',
    micTakenOver:
      'Das Mikrofon wurde gestoppt, weil Ihr Gegenüber zu sprechen begann',
    noSpeech: 'Spracheingabe wird nicht unterstützt. Bitte tippen.',
    original: 'Original',
    conversationFull:
      'Dieses Gespräch ist voll (500 Nachrichten). Senden Sie es in einem neuen Gespräch.',
    startNewAndSend: 'In neuem Gespräch senden',
  },
  VI: {
    speak: 'Nói',
    stop: 'Dừng',
    approve: 'Gửi',
    edit: 'Sửa',
    clear: 'Xoá',
    theySaid: 'Họ nói',
    preview: 'Đây là điều họ sẽ thấy',
    waiting: 'Khi họ nói, lời dịch sẽ hiện ở đây',
    placeholder: 'Nhập hoặc nói điều bạn muốn nói',
    listening: 'Đang nghe',
    translating: 'Đang dịch',
    check: 'Kiểm tra bản dịch',
    understood: 'Ý mà trình dịch đã hiểu',
    micTakenOver: 'Micrô đã tắt vì người kia bắt đầu nói',
    noSpeech: 'Trình duyệt không hỗ trợ giọng nói. Hãy nhập.',
    original: 'Bản gốc',
    conversationFull:
      'Cuộc trò chuyện này đã đầy (500 tin nhắn). Hãy gửi trong cuộc trò chuyện mới.',
    startNewAndSend: 'Gửi trong cuộc trò chuyện mới',
  },
};

const CONTROL_LABELS: Record<string, [string, string]> = {
  KO: ['언어', '전달할 말'],
  EN: ['Language', 'Your message'],
  JA: ['言語', '伝えたいこと'],
  ZH: ['语言', '你想说的话'],
  ES: ['Idioma', 'Tu mensaje'],
  FR: ['Langue', 'Votre message'],
  DE: ['Sprache', 'Ihre Nachricht'],
  VI: ['Ngôn ngữ', 'Lời của bạn'],
};

/** DeepL codes are BCP 47 tags with noncanonical casing. */
export function languageTag(code: string | undefined): string {
  if (!code) return 'und';
  try {
    return Intl.getCanonicalLocales(code)[0] ?? 'und';
  } catch {
    return 'und';
  }
}

/** Label translations may fall back to English; Chinese labels use Simplified. */
export function labelsLanguageTag(code: string | undefined): string {
  const base = (code ?? 'EN').split('-')[0].toUpperCase();
  return base === 'ZH' ? 'zh-Hans' : languageTag(MAP[base] ? base : 'EN');
}

export function labelsFor(
  code: string | undefined,
): Labels & { language: string; message: string } {
  const base = (code ?? 'EN').split('-')[0].toUpperCase();
  const [language, message] = CONTROL_LABELS[base] ?? CONTROL_LABELS.EN;
  return { ...(MAP[base] ?? MAP.EN), language, message };
}
