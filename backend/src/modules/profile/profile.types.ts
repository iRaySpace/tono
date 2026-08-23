import type { ProfileStatus } from '../../db/database.types.js';
import type { Role } from '../../common/roles.js';

/**
 * A staff account as the rest of the app sees it. Front desk and teachers are
 * both `staff`; there is no separate teachers table.
 */
export type Profile = {
  id: string;
  organization_id: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  phone_no: string | null;
  /** Contact address. Starts equal to the login address but is ours to change. */
  email: string | null;
  role: Role;
  status: ProfileStatus;
  created_at: string;
  updated_at: string;
};

/** A profile with its branch assignments resolved. Admins have none by design. */
export type ProfileWithBranches = Profile & {
  branch_ids: string[];
};

export type ProfileListFilters = {
  branchId?: string | null;
  role?: Role | null;
  status?: ProfileStatus | null;
};

/** The organization fields `/me` reports, and nothing more. */
export type MeOrganization = {
  id: string;
  name: string;
  slug: string;
  status: string;
  timezone: string;
  currency: string;
  locale: string;
};

/**
 * The `/me` payload, shared by `GET` and `PATCH` so the frontend can swap its
 * whole cached identity for the response of either.
 */
export type Me = {
  profile: ProfileWithBranches;
  organization: MeOrganization | null;
};
