import type { NextFunction, Request, Response } from 'express';
import { publicOrigin } from './google';

/**
 * The web app is served from the same origin as the API (path-based routing),
 * so cross-origin access is only granted to an explicit allowlist of the
 * project's own domains.
 */
export function allowedOrigins(): Set<string> {
  const domains = [
    process.env['PUBLIC_DOMAINS'] ?? process.env['REPLIT_DOMAINS'],
    process.env['REPLIT_DEV_DOMAIN'],
    process.env['ALLOWED_ORIGINS'],
    publicOrigin() ?? undefined,
  ]
    .filter((v): v is string => !!v)
    .flatMap((v) => v.split(','))
    .map((d) => d.trim())
    .filter(Boolean);
  return new Set(
    domains.map((d) =>
      d.startsWith('http://') || d.startsWith('https://') ? d : `https://${d}`,
    ),
  );
}

function isTrustedOrigin(req: Request, origin: string): boolean {
  return (
    allowedOrigins().has(origin) ||
    origin === `${req.protocol}://${req.get('host')}`
  );
}

/**
 * For high-impact account actions: the request must positively declare a
 * trusted Origin (browsers always send it on fetch POST/DELETE). A missing
 * Origin is rejected, unlike the general foreign-origin filter.
 */
export function requireSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Native mobile clients authenticate with an explicit Authorization: Bearer
  // header and do not send a browser Origin header. If an Origin header is
  // present, it must still be trusted.
  const origin = req.get('origin');
  if (req.authTransport === 'bearer' && !origin) {
    next();
    return;
  }
  if (!origin || !isTrustedOrigin(req, origin)) {
    res
      .status(403)
      .json({ error: 'Cross-origin request rejected', code: 'csrf_failed' });
    return;
  }
  next();
}
