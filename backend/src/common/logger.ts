import pino from 'pino';
import { env, isProduction, isTest } from '../config/env.js';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  // Structured JSON in production; readable lines in dev if pino-pretty is installed.
  ...(isProduction
    ? {}
    : {
        transport: undefined,
      }),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.SUPABASE_SERVICE_ROLE_KEY',
      '*.access_token',
      '*.refresh_token',
    ],
    remove: true,
  },
});

export type Logger = typeof logger;
