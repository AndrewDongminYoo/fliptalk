export type ConversationMode = 'split' | 'solo';
const KEY = 'maju.conversationMode';

export function readConversationMode(): ConversationMode {
  try {
    return localStorage.getItem(KEY) === 'solo' ? 'solo' : 'split';
  } catch {
    return 'split';
  }
}

export function storeConversationMode(mode: ConversationMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* The current session still keeps its mode in private browsing. */
  }
}
