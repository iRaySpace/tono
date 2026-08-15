import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * On Express 5 a rejected promise from a handler already reaches the error
 * middleware, so this is a no-op safety net. It's kept so the codebase doesn't
 * depend on that behavior staying true, and so the intent is explicit at every
 * async route.
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}
