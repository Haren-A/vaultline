import { Router } from 'express';

export function healthRouter(deps: { pingDb: () => Promise<boolean> }): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    const dbUp = await deps.pingDb();
    res.status(dbUp ? 200 : 503).json({
      status: dbUp ? 'ok' : 'degraded',
      database: dbUp ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });
  return router;
}
