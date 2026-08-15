import type { ProfileStatus, OrganizationStatus } from '../db/database.types.js';

export type { Role } from '../common/roles.js';
import type { Role } from '../common/roles.js';

/**
 * What `requireAuth` attaches to the request. Identity comes from the verified
 * token; *authority* (role, org, branches) comes from the `profiles` row, so a
 * role change takes effect without waiting for a token refresh — see §10.
 */
export type AuthContext = {
  userId: string;
  /** Contact address from `profiles`, which may differ from the login address. */
  email: string | null;
  role: Role;
  /** `null` only for `platform_admin`, who lives outside every organization. */
  organizationId: string | null;
  organizationStatus: OrganizationStatus | null;
  profileStatus: ProfileStatus;
  /**
   * From `profile_branches`. Empty for `admin` — an admin isn't branch-scoped,
   * they see the whole org. Never treat "empty" as "unrestricted": the
   * conversion to a `TenantContext` is what decides that, in one place.
   */
  branchIds: string[];
};

/**
 * A token that verified, before we know whether the caller has a profile.
 * Only `POST /organizations` runs on this — every other route needs a profile.
 */
export type VerifiedUser = {
  userId: string;
  email: string | null;
  emailConfirmed: boolean;
};
