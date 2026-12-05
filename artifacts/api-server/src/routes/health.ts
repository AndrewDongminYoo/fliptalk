import { Router, type IRouter } from 'express';
import { HealthCheckResponse } from '@workspace/api-zod';
import { checkDatabaseReadiness } from '../lib/readiness';

export function createHealthRouter(
  check: () => Promise<void> = checkDatabaseReadiness,
): IRouter {
  const router: IRouter = Router();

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
