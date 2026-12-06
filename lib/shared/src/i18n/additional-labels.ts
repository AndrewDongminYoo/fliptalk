import type { Labels } from '../i18n.ts';

/** Complete catalogs: do not spread English defaults into a translated locale. */
export const additionalLabels: Record<string, Labels> = {
  'ZH-HANT': {
    speak: '說話',
    stop: '停止',
    approve: '傳送',
    clear: '清除',
    waiting: '對方說話後，這裡會顯示翻譯',
    placeholder: '輸入或說出你想說的話',
    listening: '正在聆聽',
    translating: '翻譯中',
    check: '確認',
    keyboard: '改用打字',
    play: '再聽一次',
    understood: '翻譯器理解的意思',
    micTakenOver: '對方開始說話，麥克風已關閉',
    noSpeech: '此瀏覽器不支援語音輸入，請直接輸入。',
    sent: '已傳送',
    connectionFailed: '無法連線至翻譯服務。請檢查連線後再試一次。',
    conversationFull: '此對話已滿（500 則訊息）。可以在新對話中繼續傳送。',
    startNewAndSend: '在新對話中傳送',
    micBlocked: '麥克風已遭封鎖。請在瀏覽器設定中允許使用，或直接輸入。',
    micFailed: '語音輸入發生問題。請重試，或直接輸入。',
    keyMissing: '尚未連接翻譯金鑰',
    saveFailed: '無法儲存訊息',
    serverFailed: '翻譯服務發生問題。請稍後再試。',
    rateLimited: '請求過多。請等待約一分鐘後再確認。',
    retry: '重試',
  },
  IT: {
    speak: 'Parla',
    stop: 'Ferma',
    approve: 'Invia',
    clear: 'Cancella',
    waiting: "Quando l'altra persona parla, qui appare la traduzione",
    placeholder: 'Scrivi o di’ quello che vuoi dire',
    listening: 'In ascolto',
    translating: 'Traduzione in corso',
    check: 'Verifica',
    keyboard: 'Scrivi invece',
    play: 'Ascolta di nuovo',
    understood: 'Quello che ha capito il traduttore',
    micTakenOver:
      "Il microfono si è spento perché l'altra persona ha iniziato a parlare",
    noSpeech: 'Questo browser non supporta la voce. Usa la tastiera.',
    sent: 'Messaggio inviato',
    connectionFailed:
      'Impossibile raggiungere il servizio di traduzione. Controlla la connessione e riprova.',
    conversationFull:
      'Questa conversazione è piena (500 messaggi). Continua in una nuova per inviare il messaggio.',
    startNewAndSend: 'Invia in una nuova conversazione',
    micBlocked:
      'Il microfono è bloccato. Consentine l’uso nelle impostazioni del browser o usa la tastiera.',
    micFailed:
      'Si è verificato un problema con la voce. Riprova o usa la tastiera.',
    keyMissing: 'La chiave di traduzione non è ancora collegata',
    saveFailed: 'Impossibile salvare il messaggio',
    serverFailed:
      'Il servizio di traduzione ha riscontrato un problema. Riprova tra poco.',
    rateLimited:
      'Troppe richieste. Attendi circa un minuto e verifica di nuovo.',
    retry: 'Riprova',
  },
  PT: {
    speak: 'Falar',
    stop: 'Parar',
    approve: 'Enviar',
    clear: 'Limpar',
    waiting: 'Quando a outra pessoa falar, a tradução aparecerá aqui',
    placeholder: 'Digite ou fale o que deseja dizer',
    listening: 'Ouvindo',
    translating: 'Traduzindo',
    check: 'Verificar',
    keyboard: 'Digitar em vez disso',
    play: 'Ouvir novamente',
    understood: 'O que o tradutor entendeu',
    micTakenOver:
      'O microfone foi desligado porque a outra pessoa começou a falar',
    noSpeech: 'Este navegador não oferece entrada por voz. Use o teclado.',
    sent: 'Mensagem enviada',
    connectionFailed:
      'Não foi possível acessar o serviço de tradução. Confira a conexão e tente novamente.',
    conversationFull:
      'Esta conversa está cheia (500 mensagens). Continue em uma nova para enviar a mensagem.',
    startNewAndSend: 'Enviar em nova conversa',
    micBlocked:
      'O microfone está bloqueado. Permita o uso nas configurações do navegador ou use o teclado.',
    micFailed:
      'Houve um problema com a entrada por voz. Tente novamente ou use o teclado.',
    keyMissing: 'A chave de tradução ainda não está conectada',
    saveFailed: 'Não foi possível salvar a mensagem',
    serverFailed:
      'O serviço de tradução teve um problema. Tente novamente em instantes.',
    rateLimited:
      'Muitas solicitações. Aguarde cerca de um minuto e verifique novamente.',
    retry: 'Tentar novamente',
  },
  'PT-PT': {
    speak: 'Falar',
    stop: 'Parar',
    approve: 'Enviar',
    clear: 'Limpar',
    waiting: 'Quando a outra pessoa falar, a tradução aparece aqui',
    placeholder: 'Escreva ou diga o que pretende dizer',
    listening: 'A ouvir',
    translating: 'A traduzir',
    check: 'Verificar',
    keyboard: 'Escrever em vez disso',
    play: 'Ouvir novamente',
    understood: 'O que o tradutor entendeu',
    micTakenOver:
      'O microfone foi desligado porque a outra pessoa começou a falar',
    noSpeech: 'Este navegador não suporta a introdução por voz. Use o teclado.',
    sent: 'Mensagem enviada',
    connectionFailed:
      'Não foi possível aceder ao serviço de tradução. Verifique a ligação e tente novamente.',
    conversationFull:
      'Esta conversa está cheia (500 mensagens). Continue numa nova para enviar a mensagem.',
    startNewAndSend: 'Enviar numa nova conversa',
    micBlocked:
      'O microfone está bloqueado. Permita a utilização nas definições do navegador ou use o teclado.',
    micFailed:
      'Ocorreu um problema com a introdução por voz. Tente novamente ou use o teclado.',
    keyMissing: 'A chave de tradução ainda não está ligada',
    saveFailed: 'Não foi possível guardar a mensagem',
    serverFailed:
      'O serviço de tradução teve um problema. Tente novamente dentro de instantes.',
    rateLimited:
      'Demasiados pedidos. Aguarde cerca de um minuto e verifique novamente.',
    retry: 'Tentar novamente',
  },
  RU: {
    speak: 'Говорить',
    stop: 'Стоп',
    approve: 'Отправить',
    clear: 'Очистить',
    waiting: 'Когда собеседник заговорит, здесь появится перевод',
    placeholder: 'Напишите или произнесите то, что хотите сказать',
    listening: 'Слушаю',
    translating: 'Перевод',
    check: 'Проверить',
    keyboard: 'Написать вместо этого',
    play: 'Послушать ещё раз',
    understood: 'Как переводчик понял ваши слова',
    micTakenOver: 'Микрофон выключен, потому что собеседник начал говорить',
    noSpeech: 'Этот браузер не поддерживает голосовой ввод. Введите текст.',
    sent: 'Сообщение отправлено',
    connectionFailed:
      'Не удалось связаться со службой перевода. Проверьте соединение и повторите попытку.',
    conversationFull:
      'В этом разговоре уже 500 сообщений. Продолжите в новом, чтобы отправить сообщение.',
    startNewAndSend: 'Отправить в новом разговоре',
    micBlocked:
      'Микрофон заблокирован. Разрешите доступ в настройках браузера или введите текст.',
    micFailed: 'Ошибка голосового ввода. Попробуйте снова или введите текст.',
    keyMissing: 'Ключ перевода ещё не подключён',
    saveFailed: 'Не удалось сохранить сообщение',
    serverFailed:
      'В службе перевода произошла ошибка. Повторите попытку чуть позже.',
    rateLimited:
      'Слишком много запросов. Подождите около минуты и проверьте снова.',
    retry: 'Повторить',
  },
  ID: {
    speak: 'Bicara',
    stop: 'Berhenti',
    approve: 'Kirim',
    clear: 'Hapus',
    waiting: 'Saat lawan bicara berbicara, terjemahannya muncul di sini',
    placeholder: 'Ketik atau ucapkan yang ingin Anda sampaikan',
    listening: 'Mendengarkan',
    translating: 'Menerjemahkan',
    check: 'Periksa',
    keyboard: 'Ketik saja',
    play: 'Dengarkan lagi',
    understood: 'Yang dipahami penerjemah',
    micTakenOver: 'Mikrofon dimatikan karena lawan bicara mulai berbicara',
    noSpeech: 'Peramban ini tidak mendukung input suara. Silakan ketik.',
    sent: 'Pesan terkirim',
    connectionFailed:
      'Tidak dapat menghubungi layanan terjemahan. Periksa koneksi lalu coba lagi.',
    conversationFull:
      'Percakapan ini penuh (500 pesan). Lanjutkan di percakapan baru untuk mengirim pesan.',
    startNewAndSend: 'Kirim di percakapan baru',
    micBlocked:
      'Mikrofon diblokir. Izinkan di pengaturan peramban, atau ketik.',
    micFailed: 'Terjadi masalah pada input suara. Coba lagi atau ketik.',
    keyMissing: 'Kunci terjemahan belum terhubung',
    saveFailed: 'Pesan tidak dapat disimpan',
    serverFailed:
      'Layanan terjemahan mengalami masalah. Coba lagi sebentar lagi.',
    rateLimited:
      'Terlalu banyak permintaan. Tunggu sekitar satu menit, lalu periksa lagi.',
    retry: 'Coba lagi',
  },
  TR: {
    speak: 'Konuş',
    stop: 'Durdur',
    approve: 'Gönder',
    clear: 'Temizle',
    waiting: 'Karşınızdaki kişi konuştuğunda çeviri burada görünür',
    placeholder: 'Söylemek istediğinizi yazın veya söyleyin',
    listening: 'Dinleniyor',
    translating: 'Çevriliyor',
    check: 'Kontrol et',
    keyboard: 'Bunun yerine yaz',
    play: 'Tekrar dinle',
    understood: 'Çevirmenin anladığı anlam',
    micTakenOver:
      'Karşınızdaki kişi konuşmaya başladığı için mikrofon kapatıldı',
    noSpeech: 'Bu tarayıcı sesli girişi desteklemiyor. Lütfen yazın.',
    sent: 'Mesaj gönderildi',
    connectionFailed:
      'Çeviri hizmetine ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin.',
    conversationFull:
      'Bu konuşma doldu (500 mesaj). Mesajı göndermek için yeni bir konuşmada devam edin.',
    startNewAndSend: 'Yeni konuşmada gönder',
    micBlocked:
      'Mikrofon engellendi. Tarayıcı ayarlarından izin verin veya yazın.',
    micFailed: 'Sesli girişte bir sorun oluştu. Tekrar deneyin veya yazın.',
    keyMissing: 'Çeviri anahtarı henüz bağlanmadı',
    saveFailed: 'Mesaj kaydedilemedi',
    serverFailed:
      'Çeviri hizmetinde bir sorun oluştu. Biraz sonra tekrar deneyin.',
    rateLimited:
      'Çok fazla istek gönderildi. Yaklaşık bir dakika bekleyip tekrar kontrol edin.',
    retry: 'Tekrar dene',
  },
  NL: {
    speak: 'Spreken',
    stop: 'Stoppen',
    approve: 'Versturen',
    clear: 'Wissen',
    waiting: 'Als de ander spreekt, verschijnt de vertaling hier',
    placeholder: 'Typ of zeg wat u wilt zeggen',
    listening: 'Aan het luisteren',
    translating: 'Aan het vertalen',
    check: 'Controleren',
    keyboard: 'In plaats daarvan typen',
    play: 'Opnieuw beluisteren',
    understood: 'Wat de vertaler heeft begrepen',
    micTakenOver: 'De microfoon is uitgezet omdat de ander begon te spreken',
    noSpeech: 'Deze browser ondersteunt geen spraakinvoer. Typ uw bericht.',
    sent: 'Bericht verzonden',
    connectionFailed:
      'De vertaaldienst is niet bereikbaar. Controleer de verbinding en probeer het opnieuw.',
    conversationFull:
      'Dit gesprek is vol (500 berichten). Ga verder in een nieuw gesprek om dit te versturen.',
    startNewAndSend: 'In nieuw gesprek versturen',
    micBlocked:
      'De microfoon is geblokkeerd. Geef toestemming in de browserinstellingen of typ uw bericht.',
    micFailed:
      'Er is een probleem met de spraakinvoer. Probeer het opnieuw of typ uw bericht.',
    keyMissing: 'De vertaalsleutel is nog niet gekoppeld',
    saveFailed: 'Het bericht kon niet worden opgeslagen',
    serverFailed:
      'Er is een probleem met de vertaaldienst. Probeer het zo nog eens.',
    rateLimited:
      'Te veel verzoeken. Wacht ongeveer een minuut en controleer opnieuw.',
    retry: 'Opnieuw proberen',
  },
  PL: {
    speak: 'Mów',
    stop: 'Zatrzymaj',
    approve: 'Wyślij',
    clear: 'Wyczyść',
    waiting: 'Gdy rozmówca zacznie mówić, tutaj pojawi się tłumaczenie',
    placeholder: 'Wpisz lub powiedz, co chcesz przekazać',
    listening: 'Słucham',
    translating: 'Tłumaczenie',
    check: 'Sprawdź',
    keyboard: 'Napisz zamiast tego',
    play: 'Odtwórz ponownie',
    understood: 'Jak tłumacz zrozumiał wypowiedź',
    micTakenOver: 'Mikrofon został wyłączony, ponieważ rozmówca zaczął mówić',
    noSpeech:
      'Ta przeglądarka nie obsługuje wprowadzania głosowego. Wpisz tekst.',
    sent: 'Wiadomość wysłana',
    connectionFailed:
      'Nie można połączyć się z usługą tłumaczenia. Sprawdź połączenie i spróbuj ponownie.',
    conversationFull:
      'Ta rozmowa jest pełna (500 wiadomości). Kontynuuj w nowej, aby wysłać wiadomość.',
    startNewAndSend: 'Wyślij w nowej rozmowie',
    micBlocked:
      'Mikrofon jest zablokowany. Zezwól na dostęp w ustawieniach przeglądarki lub wpisz tekst.',
    micFailed:
      'Wystąpił problem z wprowadzaniem głosowym. Spróbuj ponownie lub wpisz tekst.',
    keyMissing: 'Klucz tłumaczenia nie został jeszcze połączony',
    saveFailed: 'Nie udało się zapisać wiadomości',
    serverFailed:
      'W usłudze tłumaczenia wystąpił problem. Spróbuj ponownie za chwilę.',
    rateLimited: 'Zbyt wiele żądań. Poczekaj około minuty i sprawdź ponownie.',
    retry: 'Spróbuj ponownie',
  },
  UK: {
    speak: 'Говорити',
    stop: 'Зупинити',
    approve: 'Надіслати',
    clear: 'Очистити',
    waiting: 'Коли співрозмовник заговорить, тут з’явиться переклад',
    placeholder: 'Напишіть або скажіть те, що хочете передати',
    listening: 'Слухаю',
    translating: 'Переклад',
    check: 'Перевірити',
    keyboard: 'Написати замість цього',
    play: 'Прослухати ще раз',
    understood: 'Як перекладач зрозумів ваші слова',
    micTakenOver: 'Мікрофон вимкнено, тому що співрозмовник почав говорити',
    noSpeech: 'Цей браузер не підтримує голосове введення. Введіть текст.',
    sent: 'Повідомлення надіслано',
    connectionFailed:
      'Не вдалося з’єднатися зі службою перекладу. Перевірте з’єднання та спробуйте ще раз.',
    conversationFull:
      'Ця розмова заповнена (500 повідомлень). Продовжте в новій, щоб надіслати повідомлення.',
    startNewAndSend: 'Надіслати в новій розмові',
    micBlocked:
      'Мікрофон заблоковано. Дозвольте доступ у налаштуваннях браузера або введіть текст.',
    micFailed:
      'Сталася помилка голосового введення. Спробуйте ще раз або введіть текст.',
    keyMissing: 'Ключ перекладу ще не підключено',
    saveFailed: 'Не вдалося зберегти повідомлення',
    serverFailed:
      'У службі перекладу сталася помилка. Спробуйте ще раз трохи пізніше.',
    rateLimited:
      'Забагато запитів. Зачекайте близько хвилини й перевірте ще раз.',
    retry: 'Спробувати ще раз',
  },
  AR: {
    speak: 'تحدث',
    stop: 'إيقاف',
    approve: 'إرسال',
    clear: 'مسح',
    waiting: 'عندما يتحدث الطرف الآخر، تظهر الترجمة هنا بلغتك',
    placeholder: 'اكتب أو قل ما تريد قوله',
    listening: 'جارٍ الاستماع',
    translating: 'جارٍ الترجمة',
    check: 'تحقق',
    keyboard: 'اكتب بدلاً من ذلك',
    play: 'استمع مجددًا',
    understood: 'ما فهمه المترجم',
    micTakenOver: 'تم إيقاف الميكروفون لأن الطرف الآخر بدأ يتحدث',
    noSpeech: 'هذا المتصفح لا يدعم الإدخال الصوتي. يرجى الكتابة.',
    sent: 'تم إرسال الرسالة',
    connectionFailed:
      'تعذر الاتصال بخدمة الترجمة. تحقق من الاتصال وحاول مجددًا.',
    conversationFull:
      'هذه المحادثة ممتلئة (500 رسالة). تابع في محادثة جديدة لإرسال الرسالة.',
    startNewAndSend: 'إرسال في محادثة جديدة',
    micBlocked:
      'الميكروفون محظور. اسمح باستخدامه في إعدادات المتصفح، أو اكتب رسالتك.',
    micFailed: 'حدثت مشكلة في الإدخال الصوتي. حاول مجددًا أو اكتب رسالتك.',
    keyMissing: 'لم يتم توصيل مفتاح الترجمة بعد',
    saveFailed: 'تعذر حفظ الرسالة',
    serverFailed: 'حدثت مشكلة في خدمة الترجمة. حاول مجددًا بعد قليل.',
    rateLimited: 'طلبات كثيرة جدًا. انتظر نحو دقيقة ثم تحقق مجددًا.',
    retry: 'حاول مجددًا',
  },
  SV: {
    speak: 'Tala',
    stop: 'Stoppa',
    approve: 'Skicka',
    clear: 'Rensa',
    waiting: 'När den andra personen talar visas översättningen här',
    placeholder: 'Skriv eller säg det du vill säga',
    listening: 'Lyssnar',
    translating: 'Översätter',
    check: 'Kontrollera',
    keyboard: 'Skriv i stället',
    play: 'Lyssna igen',
    understood: 'Vad översättaren förstod',
    micTakenOver:
      'Mikrofonen stängdes av eftersom den andra personen började tala',
    noSpeech: 'Den här webbläsaren stöder inte röstinmatning. Skriv i stället.',
    sent: 'Meddelandet har skickats',
    connectionFailed:
      'Det gick inte att nå översättningstjänsten. Kontrollera anslutningen och försök igen.',
    conversationFull:
      'Den här konversationen är full (500 meddelanden). Fortsätt i en ny för att skicka meddelandet.',
    startNewAndSend: 'Skicka i ny konversation',
    micBlocked:
      'Mikrofonen är blockerad. Tillåt den i webbläsarens inställningar eller skriv i stället.',
    micFailed:
      'Ett problem uppstod med röstinmatningen. Försök igen eller skriv i stället.',
    keyMissing: 'Översättningsnyckeln är inte ansluten ännu',
    saveFailed: 'Det gick inte att spara meddelandet',
    serverFailed:
      'Ett problem uppstod i översättningstjänsten. Försök igen om en stund.',
    rateLimited:
      'För många förfrågningar. Vänta ungefär en minut och kontrollera igen.',
    retry: 'Försök igen',
  },
};
