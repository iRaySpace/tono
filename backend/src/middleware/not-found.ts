import type { RequestHandler } from 'express';
import { NotFoundError } from '../common/errors.js';

/** Mounted after every router, before the error handler. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`No route matches ${req.method} ${req.path}`));
};
