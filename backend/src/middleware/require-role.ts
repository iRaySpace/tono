import type { RequestHandler } from 'express';
import { ForbiddenError, InternalError } from '../common/errors.js';
import { ROLES, type Role } from '../common/roles.js';

/**
 * The role gate. 403, never 404 — a role check only ever runs on resources
 * inside the caller's own organization, and anything in another organization
 * has already been turned into a 404 by the repository's org scoping (§5).
 */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const auth = req.auth;

    if (!auth) {
      next(
        new InternalError('requireRole used on a route without requireAuth — wiring bug'),
      );
      return;
    }

    if (!roles.includes(auth.role)) {
      next(new ForbiddenError(`This action requires one of: ${roles.join(', ')}`));
      return;
    }

    next();
  };
}

/** Shorthands for the two gates that appear most often. */
export const requireAdmin = requireRole(ROLES.ADMIN);
export const requirePlatformAdmin = requireRole(ROLES.PLATFORM_ADMIN);
