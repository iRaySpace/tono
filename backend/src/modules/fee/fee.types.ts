export type FeeKind = 'fee' | 'package';
export type ValidUnit = 'weeks' | 'months';

/** One line of the price list (roadmap D6), kept by admins. */
export type PriceItem = {
  id: string;
  organization_id: string;
  kind: FeeKind;
  name: string;
  price: string;
  currency: string;
  /** A package's lessons; `null` for a fee. */
  lessons: number | null;
  /** How long a sold package lasts; `null` when it never expires, and for a fee. */
  valid_for: number | null;
  valid_unit: ValidUnit | null;
  /** Charges made from this item, worked out on read. */
  charge_count: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

/** A charge as stored. Its lesson counts are never stored: see `Charge`. */
export type ChargeRecord = {
  id: string;
  organization_id: string;
  enrollment_id: string;
  price_item_id: string;
  kind: FeeKind;
  name: string;
  amount: string;
  currency: string;
  charged_on: string;
  lessons: number | null;
  expires_on: string | null;
  note: string | null;
  charged_by: string;
  charged_by_name: string | null;
  created_at: string;
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
};

/**
 * A charge as every route returns it. Lessons are worked out on each read, so a
 * voided package or a cleared mark cannot leave a stale count (roadmap D7, D8).
 */
export type Charge = ChargeRecord & {
  lessons_used: number | null;
  lessons_left: number | null;
  /** Package only: past its expiry at the school, with lessons still left. */
  expired: boolean;
};

/** One enrollment's share of a balance (roadmap D10). `owes` may be negative. */
export type EnrollmentBalance = {
  enrollment_id: string;
  charged: string;
  paid: string;
  owes: string;
  lessons_left: number;
  next_expiry: string | null;
};

export type StudentBalance = {
  currency: string;
  owes: string;
  enrollments: EnrollmentBalance[];
};

/** One row of `GET /balances`: a student over their enrollments in scope. */
export type BalanceRow = {
  student_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  branches: { branch_id: string; branch_name: string | null }[];
  currency: string;
  owes: string;
  lessons_left: number;
  next_expiry: string | null;
  lessons_expired: number;
  packages: number;
  last_payment: { paid_on: string; amount: string } | null;
};
