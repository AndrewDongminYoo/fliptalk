/**
 * Live check: asks Google whether the sign-in callback address for each
 * origin is registered for this OAuth client. Google answers an unregistered
 * redirect_uri with its `redirect_uri_mismatch` error page, which the app
 * itself never sees, so this catches the problem before users do.
 *
 * Usage:
 *   pnpm --filter @workspace/api-server run check:google-redirect -- [origin ...]
 * Without arguments, checks the origin the server would use with the current
 * environment (AUTH_PUBLIC_ORIGIN / REPLIT_DOMAINS / REPLIT_DEV_DOMAIN).
 * Requires the GOOGLE_CLIENT_ID secret.
 */
import { CALLBACK_PATH, publicOrigin } from '../src/lib/google';

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';

function normalize(origin: string): string {
  const o = /^https?:\/\//.test(origin) ? origin : `https://${origin}`;
  return new URL(o).origin;
}

/** Google encodes the error as a protobuf in `authError`; the code is plain text inside. */
function googleError(location: string): string | null {
  if (!location.includes('/signin/oauth/error')) return null;
  const raw = new URL(location).searchParams.get('authError') ?? '';
  const text = Buffer.from(raw, 'base64url').toString('latin1');
  return text.match(/[a-z_]{6,}/)?.[0] ?? 'unknown_error';
}

async function check(clientId: string, origin: string): Promise<boolean> {
  const redirectUri = `${origin}${CALLBACK_PATH}`;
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
  const res = await fetch(url, { redirect: 'manual' });
  const location = res.headers.get('location') ?? '';
  const error =
    googleError(location) ?? (res.status >= 400 ? `HTTP ${res.status}` : null);
  if (!error) {
    console.log(`OK    ${redirectUri} is accepted by Google`);
    return true;
  }
  console.error(
    error === 'redirect_uri_mismatch'
      ? `FAIL  ${redirectUri} is not registered. Add exactly this address under ` +
          `"Authorized redirect URIs" in Google Cloud Console ` +
          `(APIs & Services → Credentials → OAuth client).`
      : `FAIL  ${redirectUri}: Google returned ${error} ` +
          `(check GOOGLE_CLIENT_ID and the OAuth client in Google Cloud Console).`,
  );
  return false;
}

const clientId = process.env['GOOGLE_CLIENT_ID'];
if (!clientId) {
  console.error('GOOGLE_CLIENT_ID is not set; nothing to check.');
  process.exit(2);
}
const args = process.argv.slice(2).filter((a) => a !== '--');
const fallback = publicOrigin();
const origins = (args.length ? args : fallback ? [fallback] : []).map(
  normalize,
);
if (!origins.length) {
  console.error('No origin given and none configured in the environment.');
  process.exit(2);
}
let ok = true;
for (const origin of origins) ok = (await check(clientId, origin)) && ok;
process.exit(ok ? 0 : 1);
