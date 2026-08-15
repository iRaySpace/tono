/**
 * `GET /me` — identity, role, organization and branches in one call. The shape
 * mirrors the backend's `getMe`, which returns a *narrowed* organization: no
 * `plan`, no `billing_exempt`, no `default_country`.
 */

/** Front desk and teachers are both `staff`; there is no separate teacher role. */
export type Role = 'platform_admin' | 'admin' | 'staff';

export type ProfileStatus = 'active' | 'inactive';
export type OrganizationStatus = 'active' | 'suspended';

export interface Profile {
  id: string;
  /** Null only for `platform_admin`, who belongs to no organization. */
  organization_id: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  phone_no: string | null;
  /** Contact address, not the login credential — that lives in Supabase auth. */
  email: string | null;
  role: Role;
  status: ProfileStatus;
  created_at: string;
  updated_at: string;
  /** `[]` for admins by design, not "none assigned yet". */
  branch_ids: string[];
}

export interface MeOrganization {
  id: string;
  name: string;
  slug: string;
  /** Advisory: `suspended` renders a banner, no middleware enforces it. */
  status: OrganizationStatus;
  timezone: string;
  currency: string;
  locale: string;
}

export interface Me {
  profile: Profile;
  organization: MeOrganization | null;
}
