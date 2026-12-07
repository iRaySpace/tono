/**
 * The fees wire contract, **proposed** like the payments one: no charges or
 * price table exists yet. This mirrors `.spec/student-fees.md`, written to the
 * conventions the backend already has. When the backend ships, every field
 * here is re-checked against its source.
 *
 * Names stay `snake_case` end to end. Amounts are decimal strings, never
 * numbers; dates are `YYYY-MM-DD` strings, never `Date`.
 */

export type FeeKind = 'fee' | 'package';
export type ValidUnit = 'weeks' | 'months';

/** One line of the price list (D6): what the school charges, kept by admins. */
export interface PriceItem {
  id: string;
  organization_id: string;
  kind: FeeKind;
  name: string;
  price: string;
  /** `organizations.currency`, copied when the item was written. */
  currency: string;
  /** A package's lessons; `null` for a fee. */
  lessons: number | null;
  /** How long a sold package lasts (D8); `null` when it never expires, and for a fee. */
  valid_for: number | null;
  valid_unit: ValidUnit | null;
  /** Charges made from this item, worked out by the server. */
  charge_count: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * The body of `POST /price-items`, and of `PATCH /price-items/:id`, which takes
 * the same keys. `.strict()`: a fee carries no `lessons`, `valid_for` or
 * `valid_unit`, and `valid_unit` comes only with `valid_for`.
 */
export interface PriceItemInput {
  kind: FeeKind;
  name: string;
  price: string;
  lessons?: number;
  valid_for?: number;
  valid_unit?: ValidUnit;
}

/** `GET /price-items`: the existing `paginationQuery`, and archived items only when asked. */
export interface PriceItemQuery {
  page: number;
  limit: number;
  include_archived?: boolean;
}

/**
 * One charge to a student, against one enrollment: a fee, or a lesson package.
 * Like a payment, it is never edited; voiding is its only change.
 *
 * `kind` and `name` are copied from the price item at the sale; `amount`,
 * `lessons` and `expires_on` start as the item's and may have been changed for
 * this one sale (D6).
 */
export interface Charge {
  id: string;
  organization_id: string;
  enrollment_id: string;
  price_item_id: string;
  kind: FeeKind;
  name: string;
  amount: string;
  currency: string;
  /** A calendar day at the school, `YYYY-MM-DD`. */
  charged_on: string;
  lessons: number | null;
  /** `null` for a package that never expires, and for a fee. */
  expires_on: string | null;
  note: string | null;
  charged_by: string;
  charged_by_name: string | null;
  created_at: string;
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  /** Package only: the present marks this package took, oldest package first (D7). */
  lessons_used: number | null;
  lessons_left: number | null;
  /** Package only: past its expiry at the school with lessons still left (D8). */
  expired: boolean;
}

/**
 * The body of `POST /students/:id/charges`, `.strict()`: exactly these keys.
 *
 * A fee sends no `lessons` and no `expires_on`. A package always sends both,
 * `expires_on: null` for one that never expires, so "no expiry" is said rather
 * than assumed. `kind`, `name` and `currency` come from the item and the
 * school, server-side; under `.strict()` each would be a 400.
 */
export interface ChargeInput {
  enrollment_id: string;
  price_item_id: string;
  amount: string;
  charged_on: string;
  lessons?: number;
  expires_on?: string | null;
  note?: string;
}

/** The body of `POST /students/:id/charges/:chargeId/void`: 1–200 characters. */
export interface VoidChargeInput {
  reason: string;
}

/** `GET /students/:id/charges` paging: the existing `paginationQuery`. */
export interface ChargeQuery {
  page: number;
  limit: number;
}

/** One enrollment's share of a balance (D10). Amounts are decimal strings; `owes` may be negative. */
export interface EnrollmentBalance {
  enrollment_id: string;
  charged: string;
  paid: string;
  /** Charged minus paid; negative is credit. */
  owes: string;
  /** Lessons left across the enrollment's live packages. */
  lessons_left: number;
  /** The soonest expiry among those packages, or `null`. */
  next_expiry: string | null;
}

/**
 * One row of `GET /balances`: a student's balance over their enrollments in
 * scope, worked out as `GET /students/:id/balance` works it out.
 */
export interface BalanceRow {
  student_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  /** The student's enrollments in scope. */
  branches: { branch_id: string; branch_name: string | null }[];
  currency: string;
  /** Negative is credit. */
  owes: string;
  lessons_left: number;
  next_expiry: string | null;
  /** Lessons left unused on packages that expired (D8). */
  lessons_expired: number;
  /** Non-void packages in scope, so "None left" can be told from no package at all. */
  packages: number;
  last_payment: { paid_on: string; amount: string } | null;
}

export type BalanceSort = 'owed' | 'name';

/**
 * `GET /balances`, `.strict()`: each filter is sent only when it narrows.
 * `owing: true` keeps the students who owe more than nothing.
 */
export interface BalanceQuery {
  page: number;
  limit: number;
  q?: string;
  branch_id?: string;
  owing?: boolean;
  sort?: BalanceSort;
}

/**
 * `GET /students/:id/balance`: worked out by the server, in `numeric`, per
 * enrollment the caller can see, and summed for the student.
 */
export interface StudentBalance {
  currency: string;
  /** Every enrollment below, summed; negative is credit. */
  owes: string;
  enrollments: EnrollmentBalance[];
}
