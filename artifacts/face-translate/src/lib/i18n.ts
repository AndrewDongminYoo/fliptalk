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
    micBlocked:
      '마이크 사용이 차단되어 있어요. 브라우저 설정에서 허용하거나, 직접 입력해 주세요.',
    micFailed:
      '음성 입력에 문제가 생겼어요. 다시 시도하거나 직접 입력해 주세요.',
    keyMissing: '번역 키가 아직 연결되지 않았어요',
    saveFailed: '저장하지 못했어요',
    serverFailed: '번역 서버가 응답하지 않아요',
    rateLimited: '요청이 너무 많아요. 1분쯤 기다린 뒤 다시 확인해 주세요.',
    retry: '다시 시도',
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
    micBlocked:
      'The microphone is blocked. Allow it in your browser settings, or type instead.',
    micFailed: 'Voice input ran into a problem. Try again, or type instead.',
    keyMissing: "The translation key isn't connected yet",
    saveFailed: "Couldn't save the message",
    serverFailed: "The translation server isn't responding",
    rateLimited:
      'Too many requests. Please wait about a minute, then check again.',
    retry: 'Try again',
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
    micBlocked:
      'マイクがブロックされています。ブラウザの設定で許可するか、入力してください。',
    micFailed:
      '音声入力で問題が発生しました。もう一度試すか、入力してください。',
    keyMissing: '翻訳キーがまだ接続されていません',
    saveFailed: '保存できませんでした',
    serverFailed: '翻訳サーバーが応答しません',
    rateLimited:
      'リクエストが多すぎます。1分ほど待ってから、もう一度確認してください。',
    retry: '再試行',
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
    micBlocked: '麦克风已被阻止。请在浏览器设置中允许，或直接输入。',
    micFailed: '语音输入出现问题。请重试，或直接输入。',
    keyMissing: '翻译密钥尚未连接',
    saveFailed: '无法保存',
    serverFailed: '翻译服务器没有响应',
    rateLimited: '请求过多。请等待约一分钟后再检查。',
    retry: '重试',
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
    micBlocked:
      'El micrófono está bloqueado. Permítelo en el navegador o escribe, por favor.',
    micFailed:
      'Hubo un problema con la entrada de voz. Inténtalo de nuevo o escribe.',
    keyMissing: 'La clave de traducción aún no está conectada',
    saveFailed: 'No se pudo guardar',
    serverFailed: 'El servidor de traducción no responde',
    rateLimited: 'Demasiadas solicitudes. Espera un minuto y vuelve a revisar.',
    retry: 'Reintentar',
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
    micBlocked:
      'Le micro est bloqué. Autorisez-le dans le navigateur, ou écrivez plutôt.',
    micFailed:
      'La saisie vocale a rencontré un problème. Réessayez, ou écrivez plutôt.',
    keyMissing: "La clé de traduction n'est pas encore connectée",
    saveFailed: "Impossible d'enregistrer",
    serverFailed: 'Le serveur de traduction ne répond pas',
    rateLimited:
      'Trop de demandes. Patientez environ une minute, puis vérifiez à nouveau.',
    retry: 'Réessayer',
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
    micBlocked:
      'Das Mikrofon ist blockiert. Erlauben Sie es im Browser oder tippen Sie.',
    micFailed:
      'Bei der Spracheingabe ist ein Fehler aufgetreten. Versuchen Sie es erneut oder tippen Sie.',
    keyMissing: 'Der Übersetzungsschlüssel ist noch nicht verbunden',
    saveFailed: 'Speichern fehlgeschlagen',
    serverFailed: 'Der Übersetzungsserver antwortet nicht',
    rateLimited:
      'Zu viele Anfragen. Bitte etwa eine Minute warten und erneut prüfen.',
    retry: 'Erneut versuchen',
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
    micBlocked:
      'Micrô đang bị chặn. Hãy cho phép trong cài đặt trình duyệt, hoặc nhập.',
    micFailed: 'Nhập bằng giọng nói gặp sự cố. Hãy thử lại, hoặc nhập.',
    keyMissing: 'Khoá dịch chưa được kết nối',
    saveFailed: 'Không lưu được',
    serverFailed: 'Máy chủ dịch không phản hồi',
    rateLimited: 'Quá nhiều yêu cầu. Hãy đợi khoảng một phút rồi kiểm tra lại.',
    retry: 'Thử lại',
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
