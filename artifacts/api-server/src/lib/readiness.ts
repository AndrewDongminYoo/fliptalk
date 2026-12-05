import { pool } from '@workspace/db';

const READINESS_TIMEOUT_MS = 3000;

/**
 * Bound the HTTP wait, including pool acquisition, and share unfinished probes
 * so a stalled database cannot create an unbounded queue of health queries.
 * Keep the underlying work tracked until it settles, even after a timeout.
 */
export function createReadinessProbe(
  query: () => Promise<unknown>,
  timeoutMs = READINESS_TIMEOUT_MS,
): () => Promise<void> {
  let pending: Promise<unknown> | undefined;
  return async () => {
    if (!pending) {
      const operation = Promise.resolve().then(query);
      pending = operation;
      void operation.then(
        () => {
          pending = undefined;
        },
        () => {
          pending = undefined;
        },
      );
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Readiness check timed out')),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}

export const checkDatabaseReadiness = createReadinessProbe(async () => {
  const client = await pool.connect();
  let failed = false;
  try {
    // pg supports a per-query timeout; its QueryConfig type omits this option.
    const query = { text: 'SELECT 1', query_timeout: 2000 };
    await client.query(query);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    // A query timeout may leave work running on the socket: discard that client.
    client.release(failed);
  }
});
