/**
 * The payment wire contract, **proposed** rather than read: no `payments` table
 * or module exists yet. This mirrors `.spec/payment-entry.md`, which was written
 * to the conventions the backend already has. When the backend ships, every
 * field here is re-checked against its source, as `student.types.ts` was.
 *
 * Names stay `snake_case` end to end: they *are* the contract.
 */

export type PaymentMethod = 'cash' | 'bank_transfer' | 'e_wallet' | 'card' | 'cheque' | 'other';

/** In the order the form offers them. There is deliberately no default. */
export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'cash',
  'bank_transfer',
  'e_wallet',
  'card',
  'cheque',
  'other',
];

/** Wire values are lowercase; these are what a person reads. */
export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  e_wallet: 'E-wallet',
  card: 'Card',
  cheque: 'Cheque',
  other: 'Other',
};

/**
 * One payment, as every route returns it. A payment is void exactly when
 * `voided_at` is set; nothing else about it ever changes.
 *
 * It carries `enrollment_id` and no branch: the student page already holds the
 * enrollments, each with its `branch_name`, so the branch is looked up there.
 */
export interface Payment {
  id: string;
  organization_id: string;
  enrollment_id: string;
  /** A decimal string such as `"1500.00"`, never a number. See `payment-format.ts`. */
  amount: string;
  /** ISO 4217, copied from `organizations.currency` when the payment was written. */
  currency: string;
  /** A calendar day at the school, `YYYY-MM-DD`. Never round-tripped through `Date`. */
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  recorded_by: string;
  recorded_by_name: string | null;
  /** An instant. */
  created_at: string;
  /** An instant, or `null` while the payment stands. */
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
}

/**
 * The body of `POST /students/:id/payments`, which is `.strict()`: exactly
 * these keys.
 *
 * `currency`, `organization_id` and `recorded_by` are absent on purpose. The
 * first is the school's, copied server-side; the other two come off the token.
 * Under `.strict()` each would be a 400.
 *
 * A blank reference or note is **omitted**, never sent as `""`.
 */
export interface RecordPaymentInput {
  enrollment_id: string;
  amount: string;
  paid_on: string;
  method: PaymentMethod;
  reference?: string;
  note?: string;
}

/** The body of `POST /students/:id/payments/:paymentId/void`: 1–200 characters. */
export interface VoidPaymentInput {
  reason: string;
}

/** `GET /students/:id/payments` paging: the existing `paginationQuery`. */
export interface PaymentQuery {
  page: number;
  limit: number;
}

/**
 * `GET /payments/summary`, `.strict()`. Months are `YYYY-MM`, both ends
 * included, at most 36 of them. No `branch_id` means every branch in scope.
 */
export interface SummaryQuery {
  from: string;
  to: string;
  branch_id?: string;
}

/** A column of the summary: one branch in scope, and its total over the range. */
export interface SummaryBranch {
  branch_id: string;
  branch_name: string;
  /** A decimal string, like every amount in the summary. */
  total: string;
}

/** One month: its total across `branches`, and each branch's share in `branches` order. */
export interface SummaryMonth {
  /** `YYYY-MM`. */
  month: string;
  total: string;
  by_branch: { branch_id: string; amount: string }[];
}

/**
 * Gross collected per month, **proposed** like the rest of this file: the sum
 * of non-void payments by `paid_on`, per branch in scope.
 *
 * Every total the page shows is a field here. Nothing is missing either: every
 * month in the range, and every branch in every month, with `"0.00"` where
 * nothing was collected. So the client never adds, and never fills a gap.
 */
export interface PaymentSummary {
  /** ISO 4217: the school's, which every payment carries (roadmap D3). */
  currency: string;
  from: string;
  to: string;
  /** The columns, by `branch_name`. */
  branches: SummaryBranch[];
  /** Oldest first. */
  months: SummaryMonth[];
  total: string;
}
