import { Router, type IRouter } from 'express';
import { HealthCheckResponse } from '@workspace/api-zod';
import { checkDatabaseReadiness } from '../lib/readiness';

export function createHealthRouter(
  check: () => Promise<void> = checkDatabaseReadiness,
): IRouter {
  const router: IRouter = Router();

  // Process liveness only. Platform health checks and uptime monitors poll
  // this path so they do not keep the serverless database awake around the
  // clock; /healthz below is the database readiness probe.
  router.get('/livez', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ status: 'ok' });
  });

  router.get('/healthz', async (_req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await check();
      res.status(200).json(HealthCheckResponse.parse({ status: 'ok' }));
    } catch {
      // Deliberately omit connection details and raw database errors.
      res
        .status(503)
        .json(HealthCheckResponse.parse({ status: 'unavailable' }));
    }
  });
  return router;
}

export default createHealthRouter();
