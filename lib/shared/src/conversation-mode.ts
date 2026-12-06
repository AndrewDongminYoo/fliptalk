export type ConversationMode = 'split' | 'solo';

export const CONVERSATION_MODE_STORAGE_KEY = 'maju.conversationMode';

export function parseConversationMode(raw: string | null): ConversationMode {
  return raw === 'solo' ? 'solo' : 'split';
}
