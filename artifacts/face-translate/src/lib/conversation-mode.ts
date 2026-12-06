import {
  CONVERSATION_MODE_STORAGE_KEY,
  parseConversationMode,
  type ConversationMode,
} from '@workspace/shared';

export type { ConversationMode };

export function readConversationMode(): ConversationMode {
  try {
    return parseConversationMode(
      localStorage.getItem(CONVERSATION_MODE_STORAGE_KEY),
    );
  } catch {
    return 'split';
  }
}

export function storeConversationMode(mode: ConversationMode) {
  try {
    localStorage.setItem(CONVERSATION_MODE_STORAGE_KEY, mode);
  } catch {
    /* The current session still keeps its mode in private browsing. */
  }
}
