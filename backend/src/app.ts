import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { corsOrigins, isDevelopment } from './config/env.js';
import { requestLogger } from './middleware/request-logger.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { apiRateLimit } from './middleware/rate-limit.js';
import { healthRouter } from './health/health.controller.js';
import { docsRouter } from './docs/docs.routes.js';
import { apiRouter } from './routes.js';

/**
 * Builds the app without binding a port, so supertest can boot it in-process.
 * `server.ts` is the only thing that calls `listen`.
 */
export function createApp(): Express {
  const app = express();

  // Behind a proxy (Fly, Render, nginx), the client IP the rate limiter keys on
  // comes from X-Forwarded-For. `1` = trust exactly one hop, rather than `true`,
  // which would let a client forge the header and dodge the limiter.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins === '*' ? true : corsOrigins,
      credentials: false,
      // The frontend reads the request id off failures when reporting a bug.
      exposedHeaders: ['x-request-id'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  // Health sits above the rate limiter so a probe can never be throttled.
  app.use(healthRouter);

  // So does /docs, on the two machines that serve it at all: one page load
  // pulls a handful of swagger-ui assets, and reading the docs shouldn't spend
  // a real client's request budget.
  if (isDevelopment) {
    app.use(docsRouter);
  }

  app.use(apiRateLimit);
  app.use('/api/v1', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
