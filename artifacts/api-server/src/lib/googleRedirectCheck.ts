import { CALLBACK_PATH, publicOrigin } from './google';
import { logger } from './logger';

/**
 * Asks Google whether the sign-in callback address for an origin is
 * registered for this OAuth client. Google answers an unregistered
 * redirect_uri with its `redirect_uri_mismatch` error page, which the app
 * itself never sees, so this catches the problem before users do.
 */

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const REDIRECT_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface RedirectCheckResult {
  origin: string;
  redirectUri: string;
  ok: boolean;
  /** Google's error code (e.g. `redirect_uri_mismatch`), or a network/HTTP error. */
  error: string | null;
}

function normalizeOrigin(origin: string): string {
  const o = /^https?:\/\//.test(origin.trim())
    ? origin.trim()
    : `https://${origin.trim()}`;
  return new URL(o).origin;
}

/** Google encodes the error as a protobuf in `authError`; the code is plain text inside. */
function googleError(location: string): string | null {
  if (!location.includes('/signin/oauth/error')) return null;
  const raw = new URL(location).searchParams.get('authError') ?? '';
  const text = Buffer.from(raw, 'base64url').toString('latin1');
  return text.match(/[a-z_]{6,}/)?.[0] ?? 'unknown_error';
}

export async function checkGoogleRedirect(
  clientId: string,
  origin: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RedirectCheckResult> {
  const normalized = normalizeOrigin(origin);
  const redirectUri = `${normalized}${CALLBACK_PATH}`;
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: 'redirect-check',
    nonce: 'redirect-check',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
  }).toString();
  let error: string | null;
  try {
    const res = await fetchImpl(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    const location = res.headers.get('location') ?? '';
    error =
      googleError(location) ??
      (res.status >= 400 ? `HTTP ${res.status}` : null);
  } catch (err) {
    error = `request failed: ${(err as Error).message}`;
  }
  return { origin: normalized, redirectUri, ok: !error, error };
}

/** Human-readable outcome, including the exact address to register on failure. */
export function describeRedirectCheck(r: RedirectCheckResult): string {
  if (r.ok) return `${r.redirectUri} is accepted by Google`;
  if (r.error === 'redirect_uri_mismatch')
    return (
      `${r.redirectUri} is not registered. Add exactly this address under ` +
      `"Authorized redirect URIs" in Google Cloud Console ` +
      `(APIs & Services → Credentials → OAuth client).`
    );
  return (
    `${r.redirectUri}: Google returned ${r.error} ` +
    `(check GOOGLE_CLIENT_ID and the OAuth client in Google Cloud Console).`
  );
}

/**
 * Every origin the published app is reachable on: all PUBLIC_DOMAINS (or
 * Replit's REPLIT_DOMAINS) entries, such as the platform domain plus custom
 * domains, and AUTH_PUBLIC_ORIGIN.
 */
export function productionOrigins(): string[] {
  const hosts = [
    process.env['AUTH_PUBLIC_ORIGIN'],
    ...(
      process.env['PUBLIC_DOMAINS'] ??
      process.env['REPLIT_DOMAINS'] ??
      ''
    ).split(','),
  ]
    .map((h) => h?.trim())
    .filter((h): h is string => !!h);
  return [...new Set(hosts.map(normalizeOrigin))];
}

/** Only published deployments; dev and task-preview domains are never registered. */
function isPublishedDeployment(): boolean {
  return (
    process.env['REPLIT_DEPLOYMENT'] === '1' ||
    process.env['NODE_ENV'] === 'production'
  );
}

/**
 * Checks every production origin and logs the result. The canonical sign-in
 * origin failing breaks sign-in for everyone and is logged as an error;
 * other domains currently hand sign-in off to the canonical origin, so their
 * failure is a warning.
 */
export async function checkProductionRedirects(
  fetchImpl: typeof fetch = fetch,
): Promise<RedirectCheckResult[]> {
  const clientId = process.env['GOOGLE_CLIENT_ID'];
  if (!clientId) return [];
  const canonical = publicOrigin();
  const results: RedirectCheckResult[] = [];
  for (const origin of productionOrigins()) {
    const r = await checkGoogleRedirect(clientId, origin, fetchImpl);
    results.push(r);
    const fields = {
      redirectUri: r.redirectUri,
      googleError: r.error ?? undefined,
    };
    const msg = `Google sign-in redirect check: ${describeRedirectCheck(r)}`;
    if (r.ok) logger.info(fields, msg);
    else if (r.origin === canonical) logger.error(fields, msg);
    else
      logger.warn(
        fields,
        `${msg} Sign-in started on this domain is currently sent to ${canonical ?? 'the main domain'}.`,
      );
  }
  return results;
}

/**
 * In a published deployment, runs the check right after startup (i.e. after
 * every publish) and then daily. Never blocks startup or keeps the process
 * alive; does nothing in development or task previews.
 */
export function startGoogleRedirectCheck(
  intervalMs = REDIRECT_CHECK_INTERVAL_MS,
): () => void {
  if (!isPublishedDeployment() || !process.env['GOOGLE_CLIENT_ID'])
    return () => {};
  const run = () =>
    checkProductionRedirects().catch((err: unknown) =>
      logger.warn(
        { err: { message: (err as Error).message } },
        'Google sign-in redirect check failed to run',
      ),
    );
  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
