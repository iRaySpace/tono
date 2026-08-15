import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { env, isTest } from '../config/env.js';
import { AppError } from '../common/errors.js';

function build(windowMs: number, max: number, message: string): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // Tests assert on status codes, not on throughput; a limiter here would
    // make suites flaky as they grow.
    skip: () => isTest,
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 429, message));
    },
  });
}

/** Baseline limit for the whole API. */
export const apiRateLimit = build(
  env.RATE_LIMIT_WINDOW_MS,
  env.RATE_LIMIT_MAX,
  'Too many requests, please slow down',
);

/**
 * Signup is the only route an unprovisioned stranger can reach, so it gets a
 * much tighter bucket than everything else — see §10.
 */
export const signupRateLimit = build(
  env.SIGNUP_RATE_LIMIT_WINDOW_MS,
  env.SIGNUP_RATE_LIMIT_MAX,
  'Too many organizations created from this address, please try again later',
);
