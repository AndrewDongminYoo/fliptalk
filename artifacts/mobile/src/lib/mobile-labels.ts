import { labelsFor as sharedLabelsFor } from '@workspace/shared';
import type { CheckErrorKind } from './checked-turn';

/**
 * Combines the 20-language catalog from `@workspace/shared` with mobile-only
 * overlay, permission, and audio error strings.
 */
export function mobileLabelsFor(code: string | undefined) {
  const base = sharedLabelsFor(code);
  const isKo = (code ?? '').toUpperCase().startsWith('KO');

  const errors: Record<CheckErrorKind, string> = {
    key: base.keyMissing,
    rate: base.rateLimited,
    connection: base.connectionFailed,
    fail: base.serverFailed,
    too_long: isKo
      ? '한 번에 5,000자까지 확인할 수 있어요.'
      : 'Messages can be up to 5,000 characters.',
  };

  return {
    ...base,
    send: base.approve,
    typeButton: base.keyboard,
    ttsFailed: isKo ? '음성을 재생하지 못했어요.' : 'Could not play audio.',
    errors,
    close: isKo ? '닫기' : 'Close',
    cancel: isKo ? '취소' : 'Cancel',
    continueLabel: isKo ? '계속하기' : 'Continue',
    editHeading: isKo ? '메시지 입력' : 'Write message',
    turnDeviceCue: isKo
      ? '입력한 뒤 기기를 원래대로 돌려 상대방에게 보여 주세요.'
      : 'Type your message, then return the device so the other person can read it.',
    newConversation: isKo ? '새 대화' : 'New chat',
    clearConfirmTitle: isKo ? '새 대화를 시작할까요?' : 'Start a new chat?',
    clearConfirmBody: isKo
      ? '현재 화면의 대화는 기록에 남고, 새 대화를 시작합니다.'
      : 'This chat stays in your history and a fresh conversation starts.',
    clearConfirmAction: isKo ? '새 대화 시작' : 'Start new',
    pickLanguage: base.language,
    voicePermissionTitle: isKo
      ? '마이크와 음성 인식 권한이 필요해요'
      : 'Microphone & speech permission needed',
    voicePermissionBody: isKo
      ? '말한 내용을 바로 번역하려면 마이크와 음성 인식 권한을 허용해 주세요. 원하지 않으면 키보드로 입력할 수 있어요.'
      : 'Allow microphone and speech recognition to dictate messages. You can always type instead.',
    audioErrors: {
      permission_denied: base.micBlocked,
      no_speech: isKo
        ? '목소리가 들리지 않았어요. 다시 말해 주세요.'
        : 'No speech detected. Try speaking again.',
      network: isKo
        ? '음성 인식 연결에 문제가 있어요. 잠시 뒤 다시 시도하거나 입력해 주세요.'
        : 'Speech recognition needs a network connection. Try again or type instead.',
      not_available: base.noSpeech,
      failed: base.micFailed,
    },
  };
}
