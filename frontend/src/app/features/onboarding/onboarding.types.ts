import { OrganizationStatus } from '../../core/me/me.types';

/**
 * The body of `POST /organizations`. Note what is absent: no `slug` and no
 * `organization_id`. The slug is derived server-side, and a tenant id in a
 * request body is the classic multi-tenant leak.
 *
 * `timezone` / `currency` / `locale` / `default_country` are absent too — the
 * backend defaults them to `Asia/Manila` / `PHP` / `en-PH` / `Philippines`, and
 * every school is in PH today. See `create-organization.page.ts` for why a
 * free-text country field would be actively harmful if one were added.
 */
export interface CreateOrganizationInput {
  name: string;
  /** Optional; prefills the admin profile this call creates. */
  first_name?: string;
  last_name?: string;
}

/** The full organization row, as `POST /organizations` returns it. */
export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  plan: string;
  billing_exempt: boolean;
  timezone: string;
  currency: string;
  locale: string;
  default_country: string;
  created_at: string;
  updated_at: string;
}
