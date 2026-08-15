import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { ForbiddenError, InternalError, UnauthorizedError } from './errors.js';
import { ROLES, type Role } from './roles.js';

/**
 * The tenancy parameter every repository function takes first.
 *
 * `branchIds === null` means *unrestricted within the organization* — that's
 * the admin case. A staff context always carries a concrete array. Getting this
 * backwards would silently widen a staff member's access to the whole school,
 * which is why `fromAuth` below is the only thing allowed to build one.
 */
export type TenantContext = {
  organizationId: string;
  branchIds: string[] | null;
  role: Role;
  userId: string;
};

/**
 * The single place a `TenantContext` is constructed. Never build one inline —
 * §5 calls this out specifically, because the `null` sentinel is the kind of
 * thing that gets copy-pasted wrong.
 */
export function fromAuth(req: Request): TenantContext {
  const auth = req.auth;

  if (!auth) {
    throw new InternalError(
      'Tenant context requested on a route without requireAuth — this is a wiring bug',
    );
  }

  return tenantFromAuthContext(auth);
}

export function tenantFromAuthContext(auth: AuthContext): TenantContext {
  if (auth.role === ROLES.PLATFORM_ADMIN) {
    // Platform admins have no organization, so they have no tenant context.
    // Their routes live under /platform and take the org id explicitly.
    throw new ForbiddenError(
      'This endpoint operates within an organization; platform admins have none',
    );
  }

  if (!auth.organizationId) {
    throw new UnauthorizedError('Account is not attached to an organization');
  }

  return {
    organizationId: auth.organizationId,
    // admin -> unrestricted across the org. staff -> exactly their branches.
    branchIds: auth.role === ROLES.ADMIN ? null : auth.branchIds,
    role: auth.role,
    userId: auth.userId,
  };
}

export function isAdmin(ctx: TenantContext): boolean {
  return ctx.role === ROLES.ADMIN;
}

/** True when the caller only sees a subset of the org's branches. */
export function isBranchScoped(ctx: TenantContext): boolean {
  return ctx.branchIds !== null;
}
