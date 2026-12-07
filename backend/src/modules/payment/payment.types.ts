export type PaymentMethod =
  'cash' | 'bank_transfer' | 'e_wallet' | 'card' | 'cheque' | 'other';

/**
 * One payment. A ledger row: it is void exactly when `voided_at` is set, and
 * nothing else about it ever changes.
 */
export type Payment = {
  id: string;
  organization_id: string;
  enrollment_id: string;
  /** A decimal string such as `"1500.00"`, never a number. */
  amount: string;
  /** ISO 4217, copied from `organizations.currency` when the payment was written. */
  currency: string;
  /** A calendar day at the school, `YYYY-MM-DD`. */
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  recorded_by: string;
  recorded_by_name: string | null;
  created_at: string;
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
};

export type SummaryBranch = {
  branch_id: string;
  branch_name: string;
  total: string;
};

export type SummaryMonth = {
  /** `YYYY-MM`. */
  month: string;
  total: string;
  by_branch: { branch_id: string; amount: string }[];
};

/**
 * Gross collected per month. Nothing is missing and every total is here: every
 * month in the range and every branch in every month, with zero where nothing
 * was collected, so the client never adds and never fills a gap.
 */
export type PaymentSummary = {
  currency: string;
  from: string;
  to: string;
  branches: SummaryBranch[];
  months: SummaryMonth[];
  total: string;
};
