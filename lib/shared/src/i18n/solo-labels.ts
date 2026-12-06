export type SoloLabels = {
  soloMode: string;
  splitMode: string;
  partnerTurn: string;
  speechUnavailable: string;
};

/** Every selectable UI locale has a complete catalog; no English spreads. */
export const soloLabels: Record<string, SoloLabels> = {
  KO: {
    soloMode: '혼자 들고 통역',
    splitMode: '마주보기 화면',
    partnerTurn: '상대방 차례',
    speechUnavailable:
      '이 언어를 소리 내어 읽을 수 없어요. 큰 번역문을 보여 주세요.',
  },
  EN: {
    soloMode: 'One-person mode',
    splitMode: 'Split screen',
    partnerTurn: 'Partner’s turn',
    speechUnavailable:
      'This language cannot be read aloud here. Show the large translation instead.',
  },
  JA: {
    soloMode: '一人で持つモード',
    splitMode: '対面画面',
    partnerTurn: '相手の番',
    speechUnavailable:
      'この言語は読み上げできません。大きな翻訳文を見せてください。',
  },
  ZH: {
    soloMode: '单人持机模式',
    splitMode: '面对面屏幕',
    partnerTurn: '轮到对方说话',
    speechUnavailable: '此设备无法朗读该语言。请展示大字翻译。',
  },
  'ZH-HANT': {
    soloMode: '單人持機模式',
    splitMode: '面對面畫面',
    partnerTurn: '輪到對方說話',
    speechUnavailable: '此裝置無法朗讀此語言。請展示大字翻譯。',
  },
  ES: {
    soloMode: 'Modo de una persona',
    splitMode: 'Pantalla dividida',
    partnerTurn: 'Turno de la otra persona',
    speechUnavailable:
      'No se puede leer este idioma en voz alta aquí. Muestra la traducción ampliada.',
  },
  FR: {
    soloMode: 'Mode une personne',
    splitMode: 'Écran partagé',
    partnerTurn: 'Au tour de l’autre personne',
    speechUnavailable:
      'La lecture de cette langue est indisponible. Montrez la traduction en gros caractères.',
  },
  DE: {
    soloMode: 'Einpersonenmodus',
    splitMode: 'Geteilter Bildschirm',
    partnerTurn: 'Ihr Gegenüber ist dran',
    speechUnavailable:
      'Diese Sprache kann hier nicht vorgelesen werden. Zeigen Sie die große Übersetzung.',
  },
  IT: {
    soloMode: 'Modalità una persona',
    splitMode: 'Schermo diviso',
    partnerTurn: 'Turno dell’altra persona',
    speechUnavailable:
      'Impossibile leggere questa lingua ad alta voce. Mostra la traduzione ingrandita.',
  },
  PT: {
    soloMode: 'Modo de uma pessoa',
    splitMode: 'Tela dividida',
    partnerTurn: 'Vez da outra pessoa',
    speechUnavailable:
      'Não é possível ler este idioma em voz alta aqui. Mostre a tradução ampliada.',
  },
  'PT-PT': {
    soloMode: 'Modo de uma pessoa',
    splitMode: 'Ecrã dividido',
    partnerTurn: 'Vez da outra pessoa',
    speechUnavailable:
      'Não é possível ler este idioma em voz alta aqui. Mostre a tradução ampliada.',
  },
  RU: {
    soloMode: 'Режим для одного',
    splitMode: 'Разделённый экран',
    partnerTurn: 'Очередь собеседника',
    speechUnavailable:
      'Озвучивание этого языка недоступно. Покажите перевод крупным шрифтом.',
  },
  ID: {
    soloMode: 'Mode satu orang',
    splitMode: 'Layar terbagi',
    partnerTurn: 'Giliran lawan bicara',
    speechUnavailable:
      'Bahasa ini tidak dapat dibacakan di sini. Tunjukkan terjemahan berukuran besar.',
  },
  TR: {
    soloMode: 'Tek kişilik mod',
    splitMode: 'Bölünmüş ekran',
    partnerTurn: 'Karşı tarafın sırası',
    speechUnavailable:
      'Bu dil burada sesli okunamıyor. Büyük çeviri metnini gösterin.',
  },
  NL: {
    soloMode: 'Eenpersoonsmodus',
    splitMode: 'Gedeeld scherm',
    partnerTurn: 'Beurt van de ander',
    speechUnavailable:
      'Deze taal kan hier niet worden voorgelezen. Toon de grote vertaling.',
  },
  PL: {
    soloMode: 'Tryb jednej osoby',
    splitMode: 'Podzielony ekran',
    partnerTurn: 'Kolej rozmówcy',
    speechUnavailable:
      'Nie można odczytać tego języka na głos. Pokaż powiększone tłumaczenie.',
  },
  UK: {
    soloMode: 'Режим для одного',
    splitMode: 'Розділений екран',
    partnerTurn: 'Черга співрозмовника',
    speechUnavailable:
      'Озвучування цієї мови недоступне. Покажіть переклад великим шрифтом.',
  },
  AR: {
    soloMode: 'وضع الشخص الواحد',
    splitMode: 'الشاشة المقسمة',
    partnerTurn: 'دور الطرف الآخر',
    speechUnavailable:
      'لا يمكن قراءة هذه اللغة بصوت عالٍ هنا. اعرض الترجمة الكبيرة بدلاً من ذلك.',
  },
  SV: {
    soloMode: 'Enpersonsläge',
    splitMode: 'Delad skärm',
    partnerTurn: 'Den andras tur',
    speechUnavailable:
      'Det här språket kan inte läsas upp här. Visa den stora översättningen i stället.',
  },
};
