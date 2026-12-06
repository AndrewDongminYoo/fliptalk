import type { CheckErrorKind, Phase1LangCode } from './checked-turn';

export type Phase1Language = Readonly<{
  code: Phase1LangCode;
  nativeName: string;
  shortName: string;
}>;

export const PHASE1_LANGUAGES: readonly Phase1Language[] = [
  { code: 'KO', nativeName: '한국어', shortName: '한국어' },
  { code: 'EN-US', nativeName: 'English (US)', shortName: 'English' },
];

export type PanelLabels = Readonly<{
  waiting: string;
  placeholder: string;
  speak: string;
  stop: string;
  listening: string;
  play: string;
  typeButton: string;
  check: string;
  checking: string;
  send: string;
  clear: string;
  close: string;
  understood: string;
  sent: string;
  micTakenOver: string;
  micBlocked: string;
  micFailed: string;
  ttsFailed: string;
  permissionTitle: string;
  permissionBody: string;
  permissionAllow: string;
  pickLanguage: string;
  newConversation: string;
  newConversationConfirmTitle: string;
  newConversationConfirmBody: string;
  confirm: string;
  cancel: string;
  turnDeviceCue: string;
  editHeading: string;
  errors: Record<CheckErrorKind, string>;
}>;

const LABELS: Record<Phase1LangCode, PanelLabels> = {
  KO: {
    waiting: '상대방이 말하면 여기에 번역되어 나타납니다',
    placeholder: '하고 싶은 말을 입력해 보세요',
    speak: '말하기',
    stop: '멈춤',
    listening: '듣고 있어요...',
    play: '다시 듣기',
    typeButton: '키보드로 입력',
    check: '뜻 확인',
    checking: '번역 중...',
    send: '보내기',
    clear: '지우기',
    close: '닫기',
    understood: '번역기가 이해한 뜻',
    sent: '보냈어요',
    micTakenOver: '상대방이 말하기를 시작해서 마이크가 꺼졌어요',
    micBlocked:
      '마이크 또는 음성 인식 권한이 차단되어 있어요. 기기 설정에서 허용하거나 키보드로 입력해 주세요.',
    micFailed:
      '음성 입력에 문제가 생겼어요. 다시 시도하거나 키보드로 입력해 주세요.',
    ttsFailed: '음성 재생을 시작하지 못했어요.',
    permissionTitle: '마이크와 음성 인식 권한이 필요해요',
    permissionBody:
      '목소리로 말한 내용을 번역하려면 기기 소유자 쪽에서 권한을 허용해 주세요.',
    permissionAllow: '권한 허용',
    pickLanguage: '언어 선택',
    newConversation: '새 대화',
    newConversationConfirmTitle: '새 대화를 시작할까요?',
    newConversationConfirmBody: '현재 화면의 대화 내용이 지워집니다.',
    confirm: '새로 시작',
    cancel: '취소',
    turnDeviceCue: '화면을 상대방 쪽으로 돌려 입력한 뒤 보내기를 눌러 주세요',
    editHeading: '메시지 편집',
    errors: {
      key: '번역 키가 아직 연결되지 않았어요',
      rate: '요청이 너무 많아요. 1분쯤 기다린 뒤 다시 확인해 주세요.',
      connection:
        '번역 서비스에 연결하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.',
      fail: '번역 서비스에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.',
      too_long: '한 번에 5,000자까지만 번역할 수 있어요. 내용을 줄여 주세요.',
    },
  },
  'EN-US': {
    waiting: 'When they send a message, it appears here in your language',
    placeholder: 'Type what you want to say',
    speak: 'Speak',
    stop: 'Stop',
    listening: 'Listening...',
    play: 'Play',
    typeButton: 'Type',
    check: 'Check',
    checking: 'Translating...',
    send: 'Send',
    clear: 'Clear',
    close: 'Close',
    understood: 'What the translator understood',
    sent: 'Sent',
    micTakenOver:
      'The microphone stopped because the other person started speaking',
    micBlocked:
      'Microphone or speech recognition permission is denied. Allow it in device settings, or type instead.',
    micFailed: 'Voice input ran into a problem. Try again, or type instead.',
    ttsFailed: "Couldn't play the translation aloud.",
    permissionTitle: 'Microphone and speech permission needed',
    permissionBody:
      'Allow microphone and speech recognition on the device owner side to translate by voice.',
    permissionAllow: 'Allow permission',
    pickLanguage: 'Choose language',
    newConversation: 'New chat',
    newConversationConfirmTitle: 'Start a new conversation?',
    newConversationConfirmBody:
      'Messages currently shown on this screen will be cleared.',
    confirm: 'Start new',
    cancel: 'Cancel',
    turnDeviceCue: 'Turn the phone toward you to edit, then tap Send',
    editHeading: 'Edit message',
    errors: {
      key: "The translation key isn't connected yet",
      rate: 'Too many requests. Please wait about a minute, then check again.',
      connection:
        "Couldn't reach the translation service. Check the connection and try again.",
      fail: 'The translation service had a problem. Please try again shortly.',
      too_long: 'Messages are limited to 5,000 characters. Please shorten it.',
    },
  },
};

export function labelsFor(code: Phase1LangCode): PanelLabels {
  return LABELS[code];
}

export function languageInfo(code: Phase1LangCode): Phase1Language {
  return (
    PHASE1_LANGUAGES.find((lang) => lang.code === code) ?? PHASE1_LANGUAGES[0]!
  );
}
