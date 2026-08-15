import type { GuardianRelationship } from '../../db/database.types.js';

export type Guardian = {
  id: string;
  organization_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone_no: string | null;
  email: string | null;
  line_1: string | null;
  line_2: string | null;
  city_town: string | null;
  province: string | null;
  zip_code: string | null;
  country: string | null;
  created_at: string;
  updated_at: string;
};

/** A student as seen through a guardian — the mirror of `LinkedGuardian`. */
export type LinkedStudent = {
  id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  relationship: GuardianRelationship;
  is_primary: boolean;
};

export type GuardianDetail = Guardian & {
  students: LinkedStudent[];
};

export type GuardianListFilters = {
  q?: string | null;
};
