import * as oidc from 'openid-client';

/**
 * Google OpenID Connect configuration.
 *
 * Only basic identity scopes are requested (no offline access, no Google data
 * APIs). The redirect URI is derived from configuration only — never from the
 * request's Host header — so it always matches what is registered in Google
 * Cloud.
 */

const DEFAULT_ISSUER = 'https://accounts.google.com';
export const GOOGLE_SCOPES = 'openid email profile';
export const CALLBACK_PATH = '/api/auth/google/callback';

export class GoogleNotConfiguredError extends Error {}

function originFromHost(host: string): string {
  const h = host.trim();
  return h.startsWith('http://') || h.startsWith('https://')
    ? h.replace(/\/+$/, '')
    : `https://${h.replace(/\/+$/, '')}`;
}

/**
 * Canonical public origin used for the OAuth redirect URI.
 * AUTH_PUBLIC_ORIGIN wins; otherwise the deployment's first domain in
 * production, or the workspace dev domain in development.
 */
export function publicOrigin(): string | null {
  const explicit = process.env['AUTH_PUBLIC_ORIGIN'];
  if (explicit) return originFromHost(explicit);
  const prodDomain = (
    process.env['PUBLIC_DOMAINS'] ?? process.env['REPLIT_DOMAINS']
  )?.split(',')[0];
  const devDomain = process.env['REPLIT_DEV_DOMAIN'];
  const isDeployment =
    process.env['REPLIT_DEPLOYMENT'] === '1' ||
    process.env['NODE_ENV'] === 'production';
  const host = isDeployment
    ? (prodDomain ?? devDomain)
    : (devDomain ?? prodDomain);
  return host ? originFromHost(host) : null;
}

export function callbackUrl(): string {
  const origin = publicOrigin();
  if (!origin) throw new GoogleNotConfiguredError('No public origin');
  return `${origin}${CALLBACK_PATH}`;
}

export function isGoogleConfigured(): boolean {
  return (
    !!process.env['GOOGLE_CLIENT_ID'] &&
    !!process.env['GOOGLE_CLIENT_SECRET'] &&
    !!publicOrigin()
  );
}

function issuerUrl(): URL {
  return new URL(process.env['GOOGLE_ISSUER_URL'] || DEFAULT_ISSUER);
}

let configPromise: Promise<oidc.Configuration> | null = null;
let configKey = '';

/** Discovers (and caches) the provider configuration; failures are retried on the next call. */
export async function getGoogleConfig(): Promise<oidc.Configuration> {
  const clientId = process.env['GOOGLE_CLIENT_ID'];
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET'];
  if (!clientId || !clientSecret || !publicOrigin()) {
    throw new GoogleNotConfiguredError('Google sign-in is not configured');
  }
  const issuer = issuerUrl();
  const key = `${issuer.href}|${clientId}`;
  if (!configPromise || key !== configKey) {
    configKey = key;
    // Plain-HTTP issuers are only accepted for local test providers.
    const insecureLocal =
      issuer.protocol === 'http:' &&
      ['127.0.0.1', 'localhost'].includes(issuer.hostname) &&
      process.env['NODE_ENV'] !== 'production';
    configPromise = oidc
      .discovery(
        issuer,
        clientId,
        { client_secret: clientSecret },
        oidc.ClientSecretPost(clientSecret),
        {
          timeout: 10,
          execute: insecureLocal ? [oidc.allowInsecureRequests] : [],
        },
      )
      .catch((err: unknown) => {
        configPromise = null;
        throw err;
      });
  }
  return configPromise;
}

/** Test hook: forget the cached provider configuration. */
export function resetGoogleConfig(): void {
  configPromise = null;
  configKey = '';
}

export { oidc };
