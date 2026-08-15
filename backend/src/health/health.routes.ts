import { Router } from 'express';
import { asyncHandler } from '../common/async-handler.js';
import { checkHealth } from './health.service.js';

export const healthRouter = Router();

/**
 * Public — the only route that doesn't require a token.
 *
 * Returns 200 when the process is up and 503 when the database is unreachable,
 * so a load balancer can act on it. Liveness and readiness are the same check
 * here: an instance that can't reach Postgres can't serve anything useful.
 */
healthRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const report = await checkHealth();
    res.status(report.status === 'ok' ? 200 : 503).json(report);
  }),
);
