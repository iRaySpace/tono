import type { ProfileRole } from '../db/database.types.js';

/**
 * The one place role names are spelled out.
 *
 * The strings themselves are the `profile_role` enum in the database, so they
 * can't drift without a migration — but they were being retyped in gates,
 * schemas, scoping and docs, which is exactly where a typo turns into a silent
 * authorization hole rather than a compile error. Import from here instead.
 */
export const ROLES = {
  /** Us. Support and oversight across tenants; belongs to no organization. */
  PLATFORM_ADMIN: 'platform_admin',
  /** Whole school, every branch. Never branch-scoped. */
  ADMIN: 'admin',
  /** Front desk or teacher: exactly the branches they're assigned to. */
  STAFF: 'staff',
} as const satisfies Record<string, ProfileRole>;

export type Role = ProfileRole;

/** Every role, in the order the database enum declares them. */
export const ALL_ROLES = [ROLES.PLATFORM_ADMIN, ROLES.ADMIN, ROLES.STAFF] as const;

/**
 * The roles that live *inside* an organization — everything a customer can be.
 * These are the only roles an invite or a role change may name.
 */
export const TENANT_ROLES = [ROLES.ADMIN, ROLES.STAFF] as const;

export type TenantRole = (typeof TENANT_ROLES)[number];

/**
 * Compile-time guard: adding a value to `ProfileRole` without adding it to
 * `ALL_ROLES` makes this line an error rather than a quietly incomplete enum.
 */
type _AllRolesAreExhaustive = Exclude<ProfileRole, (typeof ALL_ROLES)[number]> extends never
  ? true
  : ['ALL_ROLES is missing a ProfileRole', Exclude<ProfileRole, (typeof ALL_ROLES)[number]>];
const _allRolesAreExhaustive: _AllRolesAreExhaustive = true;
void _allRolesAreExhaustive;
