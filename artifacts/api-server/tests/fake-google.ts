import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

/**
 * Deterministic stand-in for Google's OpenID provider: discovery, JWKS and a
 * token endpoint that enforces PKCE, client authentication and redirect_uri.
 * Tests mint authorization codes directly (the consent screen is skipped).
 */
export type CodeOverrides = {
  nonce?: string;
  aud?: string;
  iss?: string;
  expSecondsFromNow?: number;
  sub?: string;
  email?: string;
  name?: string;
};

type PendingCode = {
  challenge: string;
  nonce: string;
  redirectUri: string;
  overrides: CodeOverrides;
};

export class FakeGoogle {
  server!: Server;
  issuer = '';
  clientId = 'test-client.apps.googleusercontent.com';
  clientSecret = 'test-client-secret';
  tokenRequests = 0;
  /** Advertised authorization endpoint; defaults to this fake server. */
  authorizationEndpoint?: string;
  private codes = new Map<string, PendingCode>();
  private key!: CryptoKey;
  private jwk!: Record<string, unknown>;

  async start(): Promise<void> {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    this.key = privateKey as CryptoKey;
    this.jwk = {
      ...(await exportJWK(publicKey)),
      kid: 'k1',
      alg: 'RS256',
      use: 'sig',
    };
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.issuer = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((r) => this.server.close(() => r()));
  }

  /** Simulates the user approving consent for the given authorization URL. */
  issueCode(
    authorizeUrl: string,
    overrides: CodeOverrides = {},
  ): { code: string; state: string } {
    const u = new URL(authorizeUrl);
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, {
      challenge: u.searchParams.get('code_challenge') ?? '',
      nonce: u.searchParams.get('nonce') ?? '',
      redirectUri: u.searchParams.get('redirect_uri') ?? '',
      overrides,
    });
    return { code, state: u.searchParams.get('state') ?? '' };
  }

  private async handle(
    req: import('node:http').IncomingMessage,
    res: import('node:http').ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? '/', this.issuer);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer: this.issuer,
        authorization_endpoint:
          this.authorizationEndpoint ?? `${this.issuer}/o/oauth2/v2/auth`,
        token_endpoint: `${this.issuer}/token`,
        jwks_uri: `${this.issuer}/certs`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: [
          'client_secret_post',
          'client_secret_basic',
        ],
      });
    }
    if (url.pathname === '/certs') return json(200, { keys: [this.jwk] });
    if (url.pathname === '/token' && req.method === 'POST') {
      this.tokenRequests++;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      const code = form.get('code') ?? '';
      const pending = this.codes.get(code);
      this.codes.delete(code); // codes are single-use, like Google's
      const verifier = form.get('code_verifier') ?? '';
      const challenge = createHash('sha256')
        .update(verifier)
        .digest('base64url');
      if (
        !pending ||
        form.get('grant_type') !== 'authorization_code' ||
        form.get('client_id') !== this.clientId ||
        form.get('client_secret') !== this.clientSecret ||
        form.get('redirect_uri') !== pending.redirectUri ||
        challenge !== pending.challenge
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      const o = pending.overrides;
      const now = Math.floor(Date.now() / 1000);
      const idToken = await new SignJWT({
        nonce: o.nonce ?? pending.nonce,
        email: o.email ?? 'tester@example.com',
        email_verified: true,
        name: o.name ?? 'Test User',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(o.iss ?? this.issuer)
        .setAudience(o.aud ?? this.clientId)
        .setSubject(o.sub ?? 'google-sub-1')
        .setIssuedAt(now - 5)
        .setExpirationTime(now + (o.expSecondsFromNow ?? 300))
        .sign(this.key);
      return json(200, {
        access_token: 'at-' + randomBytes(8).toString('hex'),
        token_type: 'Bearer',
        expires_in: 3599,
        scope: 'openid email profile',
        id_token: idToken,
      });
    }
    json(404, { error: 'not_found' });
  }
}
