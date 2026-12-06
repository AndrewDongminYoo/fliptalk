export type ConversationLoadAction =
  'loading' | 'ready' | 'create_new' | 'session_expired' | 'retryable_error';

/**
 * Extracts an HTTP status code from generated API client errors (`ApiError`)
 * or plain error objects carrying a numeric `status` field.
 */
function extractErrorStatus(err: unknown): number | null {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isFinite(status)) return status;
  }
  return null;
}

/**
 * Extracts a structured server error code (e.g. `session_expired`,
 * `conversation_full`) from an `ApiError`'s parsed `data` body.
 */
function extractErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'code' in data) {
      const code = (data as { code?: unknown }).code;
      if (typeof code === 'string' && code) return code;
    }
  }
  return null;
}

export function isSessionExpiredError(err: unknown): boolean {
  return (
    extractErrorStatus(err) === 401 &&
    extractErrorCode(err) === 'session_expired'
  );
}

export function isConversationFullError(err: unknown): boolean {
  return (
    extractErrorStatus(err) === 409 &&
    extractErrorCode(err) === 'conversation_full'
  );
}

export function isInvalidCheckTokenError(err: unknown): boolean {
  return (
    extractErrorStatus(err) === 400 &&
    extractErrorCode(err) === 'invalid_check_token'
  );
}

/**
 * Error-aware conversation loading policy:
 * - Only create a new conversation when there is no remembered ID or the
 *   remembered ID is definitively gone (`404`).
 * - Surface `session_expired` on `401` so the caller prompts re-auth or
 *   explicitly resets identity instead of silently creating a guest conversation.
 * - Surface `retryable_error` on network failures and `5xx` so transient errors
 *   never orphan an existing conversation.
 */
export function resolveConversationLoadAction(params: {
  rememberedId: number | null;
  queryStatus: 'pending' | 'success' | 'error';
  error: unknown;
}): ConversationLoadAction {
  if (params.rememberedId === null) return 'create_new';
  if (params.queryStatus === 'success') return 'ready';
  if (params.queryStatus === 'pending') return 'loading';

  const status = extractErrorStatus(params.error);
  if (status === 404) return 'create_new';
  if (status === 401) return 'session_expired';
  return 'retryable_error';
}
