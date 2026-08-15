import type { OrganizationStatus } from '../../db/database.types.js';

export type Organization = {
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
};

/**
 * What `GET /organization` returns. `usage.active_students` is the billable
 * metric, read from the `organization_active_students` view so the number here
 * and the number on a future invoice have one definition.
 */
export type OrganizationWithUsage = Organization & {
  usage: { active_students: number };
};

export type PlatformOrganizationFilters = {
  status?: OrganizationStatus | null;
  q?: string | null;
};
