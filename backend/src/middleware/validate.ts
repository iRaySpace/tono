import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { ValidationError } from '../common/errors.js';

export type ValidationTargets = {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
};

type Issue = { path: string; message: string; code: string };

/**
 * The `@Valid` equivalent: applied per route, parses the named parts of the
 * request and **replaces** them with the parsed output, so coercions and
 * defaults are what downstream code sees.
 *
 *   router.post('/', validate({ body: createStudentSchema }), controller.create);
 *
 * Failures throw a `ValidationError` carrying the flattened Zod issues; the
 * error handler renders them as `error.details`.
 */
export function validate(targets: ValidationTargets): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const issues: Issue[] = [];

    for (const key of ['body', 'params', 'query'] as const) {
      const schema = targets[key];
      if (!schema) continue;

      const result = schema.safeParse(req[key]);

      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            // `body.phone_no` reads better in an error payload than `phone_no`
            // when three parts of the request can each fail.
            path: [key, ...issue.path].join('.'),
            message: issue.message,
            code: issue.code,
          });
        }
        continue;
      }

      assign(req, key, result.data);
    }

    if (issues.length > 0) {
      next(new ValidationError('Request validation failed', issues));
      return;
    }

    next();
  };
}

/**
 * Express 5 exposes `req.query` as a getter with no setter, so a plain
 * assignment throws. `defineProperty` is the supported way to swap in the
 * parsed value; `body` and `params` are ordinary properties but go through the
 * same path so all three behave identically.
 */
function assign(req: Request, key: 'body' | 'params' | 'query', value: unknown): void {
  Object.defineProperty(req, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
