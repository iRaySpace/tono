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

/**
 * The body of `PATCH /me`, mirroring `updateMeSchema` — the one write open to
 * every role, because `meRouter` sits outside `profileRouter.use(requireAdmin)`.
 *
 * What it *omits* is the design, and all four omissions are `.strict()` 400s
 * rather than keys the server quietly drops:
 *
 * - `role` and `status`, because self-promotion and self-deactivation are
 *   exactly what the admin gate on `/profiles` exists to prevent.
 * - `email`, because the contact address is an admin's to manage. There is no
 *   legal request that changes it from here, which is why the form disables
 *   that control rather than validating it.
 * - `branch_ids`, because assignments have their own endpoint and belong to
 *   whoever may decide what other people can see.
 *
 * At least one key is required: an empty body is a 400, not a no-op. `null` is
 * meaningful and distinct from absence — the server reads an omitted key as
 * "leave this column alone" and an explicit `null` as "clear it" — so only the
 * two nullable columns accept one.
 *
 * It lives here rather than beside the profile screen because `MeService` is a
 * core service; a core file importing a wire type out of `features/` would
 * invert the dependency direction the rest of the app keeps.
 */
export interface UpdateMeInput {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
  /** Sent exactly as typed; the server normalizes to E.164. */
  phone_no?: string | null;
}
