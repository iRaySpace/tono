import { AttendanceStatus } from '../attendance/attendance.types';
import { BalanceRow } from '../payment/fee.types';
import { Month } from '../payment/month-range';
import { PaymentSummary } from '../payment/payment.types';

/**
 * What the dashboard reads. **Not a contract:** no API exists for it yet, and
 * `.spec/dashboard.md` lists where each figure would come from. The names
 * follow the wire's conventions so the backend slice can keep them: `snake_case`,
 * amounts as decimal strings, days as `YYYY-MM-DD`.
 *
 * Every figure is a field. The client adds nothing up.
 */

export interface DashboardBranchOption {
  id: string;
  name: string;
}

export interface DashboardMark {
  id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  branch_name: string;
  status: AttendanceStatus;
  marked_at: string;
}

export interface DashboardBranchRow {
  branch_id: string;
  branch_name: string;
  active_students: number;
  present: number;
  collected_this_month: string;
}

export interface DashboardOverview {
  /** The school's today, which "today" and "this month" are measured from. */
  as_of: string;
  currency: string;
  current_month: Month;
  previous_month: Month;
  /** Every branch in the caller's scope, whichever one is selected. */
  branches: DashboardBranchOption[];
  active_students: number;
  present: number;
  absent: number;
  excused: number;
  collected_this_month: string;
  collected_last_month: string;
  summary: PaymentSummary;
  marks: DashboardMark[];
  running_out: BalanceRow[];
  by_branch: DashboardBranchRow[];
}

/** Apart from the overview, so a failure here leaves the rest of the page standing. */
export interface DashboardBalances {
  students_owing: number;
  top_owing: BalanceRow[];
  owing_by_branch: { branch_id: string; students_owing: number }[];
}
