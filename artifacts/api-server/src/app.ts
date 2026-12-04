import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import cors, { type CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import router from './routes';
import { logger } from './lib/logger';
import {
  accountSession,
  deviceSession,
  requireSessionSecret,
} from './middlewares/session';
import { publicOrigin } from './lib/google';
import { apiRateLimit } from './middlewares/rateLimit';

// The web app is served from the same origin as the API (path-based routing),
// so cross-origin access is only granted to an explicit allowlist of the
// project's own domains. Any other origin gets no CORS headers at all.
function allowedOrigins(): Set<string> {
  const domains = [
    process.env['REPLIT_DOMAINS'],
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

const origins = allowedOrigins();
const corsOptions: CorsOptions = {
  origin: (origin, cb) => cb(null, !origin || origins.has(origin)),
  credentials: true,
};

/**
 * Defence in depth against cross-site request forgery: state-changing
 * requests that declare a foreign Origin are rejected outright (SameSite=Lax
 * cookies and per-session CSRF tokens on logout/import are the other layers).
 */
function rejectForeignOrigin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const origin = req.get('origin');
  if (
    origin &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    !origins.has(origin) &&
    origin !== `${req.protocol}://${req.get('host')}`
  ) {
    res
      .status(403)
      .json({ error: 'Cross-origin request rejected', code: 'csrf_failed' });
    return;
  }
  next();
}

const app: Express = express();

// Behind the Replit proxy; trust the single hop so req.ip reflects the client.
app.set('trust proxy', 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split('?')[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors(corsOptions));
app.use(cookieParser(requireSessionSecret()));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true }));

app.use(
  '/api',
  apiRateLimit,
  rejectForeignOrigin,
  deviceSession,
  accountSession,
  router,
);

export default app;
