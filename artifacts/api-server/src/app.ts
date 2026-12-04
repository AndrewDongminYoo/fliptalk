import express, { type Express } from 'express';
import cors, { type CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import router from './routes';
import { logger } from './lib/logger';
import { deviceSession, requireSessionSecret } from './middlewares/session';
import { apiRateLimit } from './middlewares/rateLimit';

// The web app is served from the same origin as the API (path-based routing),
// so cross-origin access is only granted to an explicit allowlist of the
// project's own domains. Any other origin gets no CORS headers at all.
function allowedOrigins(): Set<string> {
  const domains = [
    process.env['REPLIT_DOMAINS'],
    process.env['REPLIT_DEV_DOMAIN'],
    process.env['ALLOWED_ORIGINS'],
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

app.use('/api', apiRateLimit, deviceSession, router);

export default app;
