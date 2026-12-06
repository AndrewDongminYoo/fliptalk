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
  typeButton: string;
  check: string;
  checking: string;
  send: string;
  clear: string;
  close: string;
  understood: string;
  sent: string;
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
    typeButton: '키보드로 입력',
    check: '뜻 확인',
    checking: '번역 중...',
    send: '보내기',
    clear: '지우기',
    close: '닫기',
    understood: '번역기가 이해한 뜻',
    sent: '보냈어요',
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
    typeButton: 'Type',
    check: 'Check',
    checking: 'Translating...',
    send: 'Send',
    clear: 'Clear',
    close: 'Close',
    understood: 'What the translator understood',
    sent: 'Sent',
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
