/**
 * Live check: asks Google whether the sign-in callback address for each
 * origin is registered for this OAuth client.
 *
 * Usage:
 *   pnpm --filter @workspace/api-server run check:google-redirect -- [origin ...]
 * Without arguments, checks the origin the server would use with the current
 * environment (AUTH_PUBLIC_ORIGIN, or the first PUBLIC_DOMAINS entry when
 * NODE_ENV is production).
 * Requires the GOOGLE_CLIENT_ID secret.
 *
 * Published deployments run the same check automatically for every
 * production domain at startup (see startGoogleRedirectCheck).
 */
import { publicOrigin } from '../src/lib/google';
import {
  checkGoogleRedirect,
  describeRedirectCheck,
} from '../src/lib/googleRedirectCheck';

const clientId = process.env['GOOGLE_CLIENT_ID'];
if (!clientId) {
  console.error('GOOGLE_CLIENT_ID is not set; nothing to check.');
  process.exit(2);
}
const args = process.argv.slice(2).filter((a) => a !== '--');
const fallback = publicOrigin();
const origins = args.length ? args : fallback ? [fallback] : [];
if (!origins.length) {
  console.error('No origin given and none configured in the environment.');
  process.exit(2);
}
let ok = true;
for (const origin of origins) {
  const r = await checkGoogleRedirect(clientId, origin);
  if (r.ok) console.log(`OK    ${describeRedirectCheck(r)}`);
  else console.error(`FAIL  ${describeRedirectCheck(r)}`);
  ok = r.ok && ok;
}
process.exit(ok ? 0 : 1);
