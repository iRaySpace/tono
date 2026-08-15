import pino from 'pino';
import { env, isTest } from '../config/env.js';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  // Human-readable lines everywhere for now, production included. Drop the
  // transport to go back to structured JSON on stdout.
  transport: isTest
    ? undefined
    : {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss.l',
          ignore: 'pid,hostname',
          singleLine: false,
        },
      },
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
