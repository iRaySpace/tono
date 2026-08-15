import type { RequestHandler } from 'express';
import { UnauthorizedError } from '../common/errors.js';
import { asyncHandler } from '../common/async-handler.js';
import { extractBearerToken, isEmailConfirmed, verifyAccessToken } from '../auth/jwt.js';
import { getCachedProfile, setCachedProfile } from '../auth/profile-cache.js';
import { findAuthContext } from '../modules/profile/profile.repository.js';

/**
 * Verifies the bearer token, resolves the caller's profile, and attaches the
 * result as `req.auth`.
 *
 * Mounted once on the /api/v1 router rather than per route, so a newly added
 * route is authenticated by default and opting out is the deliberate act.
 */
export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req.headers.authorization);
  const payload = await verifyAccessToken(token);

  const cached = getCachedProfile(payload.sub);
  const auth = cached ?? (await findAuthContext(payload.sub));

  if (!auth) {
    // The token is valid and the account exists in auth.users, but there is no
    // profile — the state a half-finished signup sits in. 401 rather than 403:
    // the caller isn't provisioned, and POST /organizations is how they finish.
    throw new UnauthorizedError('Account is not provisioned');
  }

  if (auth.profileStatus === 'inactive') {
    // How access is revoked. The row stays for referential integrity — every
    // class and attendance record that references it still resolves.
    throw new UnauthorizedError('Account is inactive');
  }

  // organizations.status = 'suspended' is deliberately NOT checked here.
  // Suspension is advisory: GET /me reports it and the frontend shows a banner.
  // Locking a paying customer out of their own records over a billing state is
  // a support ticket waiting to happen. See §10.

  if (!cached) setCachedProfile(payload.sub, auth);

  req.auth = auth;
  next();
});

/**
 * Token verification without requiring a profile.
 *
 * `POST /api/v1/organizations` is the only route that uses this, because a
 * missing profile is its expected input rather than a rejection. If a second
 * route ever needs it, that's a signal the provisioning model changed.
 */
export const requireVerifiedUser: RequestHandler = asyncHandler(
  async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    const payload = await verifyAccessToken(token);

    req.verifiedUser = {
      userId: payload.sub,
      email: payload.email ?? null,
      emailConfirmed: isEmailConfirmed(payload),
    };

    next();
  },
);
