import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { logger } from '../common/logger.js';

/**
 * Assigns each request an id — reusing an upstream `x-request-id` when a proxy
 * set one — logs it, and echoes it in the response header. The same id appears
 * in error responses, so a user-reported failure maps to exactly one log line.
 */
export const requestLogger = pinoHttp({
  logger,
  genReqId(req: IncomingMessage, res: ServerResponse) {
    const existing = req.headers['x-request-id'];
    const id = (Array.isArray(existing) ? existing[0] : existing) || randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  customLogLevel(_req: IncomingMessage, res: ServerResponse, err?: Error) {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  // The error handler already logs failures with full context; this would
  // duplicate them at a second level.
  customErrorMessage(_req: IncomingMessage, res: ServerResponse) {
    return `request failed with ${res.statusCode}`;
  },
  autoLogging: {
    ignore(req: IncomingMessage) {
      return req.url === '/health';
    },
  },
});
