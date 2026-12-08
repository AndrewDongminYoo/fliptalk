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
import healthRouter from './routes/health';
import { logger } from './lib/logger';
import {
  accountSession,
  deviceSession,
  requireSessionSecret,
} from './middlewares/session';
import { allowedOrigins } from './lib/origins';
import { apiRateLimit } from './middlewares/rateLimit';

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

// Behind one platform proxy (Fly.io, or Replit before it); trust that single
// hop so req.ip reflects the client.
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
// Monitoring must not depend on cookies, account lookup or guest sessions.
// Retain the general request limit to bound abuse of the public DB probe.
app.use('/api', apiRateLimit, healthRouter);
app.use(cookieParser(requireSessionSecret()));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/api', rejectForeignOrigin, deviceSession, accountSession, router);

export default app;
