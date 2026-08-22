/**
 * The staff wire contract, mirroring `backend/src/modules/profile/`.
 *
 * A row here is an **authorization decision**, not a directory entry: `role`
 * decides what someone may do and `branch_ids` decides what they may see, both
 * re-read server-side on their next request. That is why every route in the
 * module is `requireAdmin` and why "delete" is deactivation.
 */

import { ProfileStatus, Role } from '../../core/me/me.types';

/**
 * Re-exported, never redeclared. `core/me/me.types.ts` already describes this
 * exact shape — it is what `GET /me` returns — and a second declaration of a
 * wire contract is a second thing to keep in step with the server.
 */
export type { Profile, Role, ProfileStatus } from '../../core/me/me.types';

/**
 * The roles that live *inside* an organization. `platform_admin` is readable as
 * a filter but can never be assigned: `inviteProfileSchema` and
 * `updateProfileSchema` both take `TENANT_ROLES` only.
 */
export type TenantRole = Extract<Role, 'admin' | 'staff'>;

/**
 * The body of `POST /profiles/invite`, mirroring `inviteProfileSchema`.
 *
 * That schema is `.strict()`, so this is the exact set of keys that may be
 * sent. `organization_id` is absent because it comes off the bearer token — a
 * tenant id in a request body is the classic multi-tenant leak.
 *
 * `branch_ids` is required by this type even though the schema defaults it to
 * `[]`, because the choice is never accidental: a staff invite with an empty
 * array is refused (400 *and* 403), and an admin's must be empty.
 */
export interface InviteStaffInput {
  email: string;
  first_name: string;
  last_name: string;
  middle_name?: string;
  /** Sent exactly as typed; the server normalizes to E.164. */
  phone_no?: string;
  role: TenantRole;
  branch_ids: string[];
}

/**
 * The body of `PATCH /profiles/:id` — the same object `.partial().strict()`
 * plus "at least one key", so an empty body is a 400 rather than a no-op.
 *
 * `null` is meaningful and distinct from absence: the server's `!== undefined`
 * checks read an omitted key as "leave this column alone" and an explicit
 * `null` as "clear it".
 *
 * `branch_ids` is deliberately absent — assignments have their own endpoint,
 * and `.strict()` makes sending it here a 400.
 */
export interface UpdateStaffInput {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
  phone_no?: string | null;
  /** The *contact* address. The login credential lives in Supabase auth. */
  email?: string;
  role?: TenantRole;
  status?: ProfileStatus;
}

/**
 * `GET /profiles` query, mirroring `profileQuerySchema`.
 *
 * There is no `q` and no pagination: the endpoint returns every profile in the
 * organization, ordered by `last_name`. Searching is the client's job.
 *
 * `role` accepts `platform_admin` even though it cannot be assigned — reading a
 * role you may not grant is intentional.
 */
export interface StaffQuery {
  branch_id?: string;
  role?: Role;
  status?: ProfileStatus;
}
