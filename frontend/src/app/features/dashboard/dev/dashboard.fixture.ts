import { AttendanceStatus } from '../../attendance/attendance.types';
import { BalanceRow } from '../../payment/fee.types';
import { DashboardBalances, DashboardMark, DashboardOverview } from '../dashboard.types';

/**
 * The dashboard's fixed sample data, all of it, as of one fixed day. It goes
 * when an API exists; nothing else imports it but `DashboardDataService`.
 *
 * Totals are written out rather than summed, the way a response would carry
 * them. A student enrolled at two branches counts once in `school`, and once
 * in each branch: that is why `school.active_students` is below the branches' sum.
 */

export interface FixtureScope {
  isAdmin: boolean;
  /** `null` is every branch in scope. */
  branchId: string | null;
}

type BranchId = 'main' | 'makati' | 'qc';

interface Figures {
  active_students: number;
  present: number;
  absent: number;
  excused: number;
  students_owing: number;
  /** One per `MONTHS`. */
  months: string[];
  total: string;
}

const AS_OF = '2026-11-10';
const CURRENCY = 'PHP';
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

const BRANCH_NAMES: Record<BranchId, string> = {
  main: 'Main Campus',
  makati: 'Makati',
  qc: 'Quezon City',
};

const ADMIN_BRANCHES: BranchId[] = ['main', 'makati', 'qc'];
/** Stands in for the server narrowing staff to their own branches. */
const STAFF_BRANCHES: BranchId[] = ['main', 'makati'];

const BRANCH_FIGURES: Record<BranchId, Figures> = {
  main: {
    active_students: 86,
    present: 14,
    absent: 2,
    excused: 1,
    students_owing: 7,
    months: ['92000.00', '101500.00', '88250.00', '110000.00', '104750.00', '68400.00'],
    total: '564900.00',
  },
  makati: {
    active_students: 52,
    present: 9,
    absent: 1,
    excused: 0,
    students_owing: 4,
    months: ['54000.00', '61250.00', '58000.00', '63500.00', '66000.00', '41250.00'],
    total: '344000.00',
  },
  qc: {
    active_students: 31,
    present: 5,
    absent: 1,
    excused: 1,
    students_owing: 3,
    months: ['24500.00', '28000.00', '31250.00', '29500.00', '33000.00', '18500.00'],
    total: '164750.00',
  },
};

const SCHOOL_FIGURES: Figures = {
  active_students: 165,
  present: 28,
  absent: 4,
  excused: 2,
  students_owing: 13,
  months: ['170500.00', '190750.00', '177500.00', '203000.00', '203750.00', '128150.00'],
  total: '1073650.00',
};

const STAFF_FIGURES: Figures = {
  active_students: 135,
  present: 23,
  absent: 3,
  excused: 1,
  students_owing: 11,
  months: ['146000.00', '162750.00', '146250.00', '173500.00', '170750.00', '109650.00'],
  total: '908900.00',
};

function mark(
  id: string,
  first_name: string,
  last_name: string,
  branch: BranchId,
  marked_at: string,
  status: AttendanceStatus,
): DashboardMark & { branch: BranchId } {
  return {
    id: `mark-${id}`,
    student_id: `sample-${id}`,
    first_name,
    last_name,
    branch,
    branch_name: BRANCH_NAMES[branch],
    status,
    marked_at,
  };
}

/** Latest first. Manila is UTC+8, so 02:42Z reads 10:42 AM at the school. */
const MARKS = [
  mark('sofia', 'Sofia', 'Peña', 'main', '2026-11-10T02:42:00Z', 'present'),
  mark('miguel', 'Miguel', 'Dela Cruz', 'makati', '2026-11-10T02:38:00Z', 'present'),
  mark('lucas', 'Lucas', 'Tan', 'qc', '2026-11-10T02:31:00Z', 'present'),
  mark('bea', 'Bea', 'Santos', 'makati', '2026-11-10T02:20:00Z', 'excused'),
  mark('noah', 'Noah', 'Garcia', 'main', '2026-11-10T02:05:00Z', 'absent'),
  mark('mia', 'Mia', 'Villanueva', 'main', '2026-11-10T01:58:00Z', 'present'),
  mark('liam', 'Liam', 'Aquino', 'makati', '2026-11-10T01:44:00Z', 'present'),
  mark('iris', 'Iris', 'Flores', 'qc', '2026-11-10T01:30:00Z', 'excused'),
  mark('ana', 'Ana', 'Reyes', 'main', '2026-11-10T01:12:00Z', 'present'),
  mark('ethan', 'Ethan', 'Ramos', 'makati', '2026-11-10T01:05:00Z', 'present'),
  mark('chloe', 'Chloe', 'Lim', 'qc', '2026-11-10T00:58:00Z', 'present'),
  mark('kai', 'Kai', 'Mendoza', 'qc', '2026-11-10T00:47:00Z', 'absent'),
];

function balance(
  id: string,
  first_name: string,
  last_name: string,
  branch: BranchId,
  overrides: Partial<BalanceRow>,
): BalanceRow & { branch: BranchId } {
  return {
    student_id: `sample-${id}`,
    first_name,
    middle_name: null,
    last_name,
    branch,
    branches: [{ branch_id: branch, branch_name: BRANCH_NAMES[branch] }],
    currency: CURRENCY,
    owes: '0.00',
    lessons_left: 0,
    next_expiry: null,
    lessons_expired: 0,
    packages: 1,
    last_payment: null,
    ...overrides,
  };
}

const paid = (paid_on: string, amount: string) => ({ last_payment: { paid_on, amount } });

/** Largest balance first. */
const OWING = [
  balance('ana', 'Ana', 'Reyes', 'main', { owes: '9500.00', ...paid('2026-10-12', '4500.00') }),
  balance('miguel', 'Miguel', 'Dela Cruz', 'makati', { owes: '7200.00', ...paid('2026-09-30', '3000.00') }),
  balance('sofia', 'Sofia', 'Peña', 'main', { owes: '6000.00' }),
  balance('lucas', 'Lucas', 'Tan', 'qc', { owes: '4800.00', ...paid('2026-11-02', '2000.00') }),
  balance('bea', 'Bea', 'Santos', 'makati', { owes: '3500.00', ...paid('2026-10-28', '1500.00') }),
  balance('noah', 'Noah', 'Garcia', 'main', { owes: '3000.00', ...paid('2026-10-05', '1500.00') }),
  balance('chloe', 'Chloe', 'Lim', 'qc', { owes: '2500.00', ...paid('2026-10-19', '2500.00') }),
  balance('ethan', 'Ethan', 'Ramos', 'makati', { owes: '2250.00', ...paid('2026-11-04', '1000.00') }),
  balance('paolo', 'Paolo', 'Cruz', 'main', { owes: '2000.00', ...paid('2026-10-30', '1000.00') }),
  balance('hannah', 'Hannah', 'Sy', 'qc', { owes: '1500.00', ...paid('2026-10-08', '750.00') }),
];

/** Most urgent first: nothing left, then expired, then the soonest to run out. */
const RUNNING_OUT = [
  balance('kai', 'Kai', 'Mendoza', 'qc', {}),
  balance('iris', 'Iris', 'Flores', 'qc', { lessons_expired: 2 }),
  balance('mia', 'Mia', 'Villanueva', 'main', { lessons_left: 1, next_expiry: '2026-11-14' }),
  balance('zoe', 'Zoe', 'Bautista', 'main', { lessons_left: 5, next_expiry: '2026-11-20' }),
  balance('liam', 'Liam', 'Aquino', 'makati', { lessons_left: 2 }),
  balance('rafael', 'Rafael', 'Ong', 'qc', { lessons_left: 1 }),
  balance('elle', 'Elle', 'Navarro', 'main', { lessons_left: 2, next_expiry: '2026-12-18' }),
];

function branchesFor(scope: FixtureScope): BranchId[] {
  return scope.isAdmin ? ADMIN_BRANCHES : STAFF_BRANCHES;
}

function figuresFor(scope: FixtureScope): Figures {
  const selected = branchesFor(scope).find((id) => id === scope.branchId);
  if (selected) return BRANCH_FIGURES[selected];
  return scope.isAdmin ? SCHOOL_FIGURES : STAFF_FIGURES;
}

function inScope(scope: FixtureScope) {
  const ids = branchesFor(scope);
  return (row: { branch: BranchId }) =>
    ids.includes(row.branch) && (scope.branchId === null || row.branch === scope.branchId);
}

export function fixtureOverview(scope: FixtureScope): DashboardOverview {
  const figures = figuresFor(scope);
  const ids = branchesFor(scope);
  const columns = ids.filter((id) => scope.branchId === null || id === scope.branchId);

  return {
    as_of: AS_OF,
    currency: CURRENCY,
    current_month: MONTHS[5],
    previous_month: MONTHS[4],
    branches: ids.map((id) => ({ id, name: BRANCH_NAMES[id] })),
    active_students: figures.active_students,
    present: figures.present,
    absent: figures.absent,
    excused: figures.excused,
    collected_this_month: figures.months[5],
    collected_last_month: figures.months[4],
    summary: {
      currency: CURRENCY,
      from: MONTHS[0],
      to: MONTHS[5],
      branches: columns.map((id) => ({
        branch_id: id,
        branch_name: BRANCH_NAMES[id],
        total: BRANCH_FIGURES[id].total,
      })),
      months: MONTHS.map((month, index) => ({
        month,
        total: figures.months[index],
        by_branch: columns.map((id) => ({ branch_id: id, amount: BRANCH_FIGURES[id].months[index] })),
      })),
      total: figures.total,
    },
    marks: MARKS.filter(inScope(scope)).slice(0, 6),
    running_out: RUNNING_OUT.filter(inScope(scope)).slice(0, 5),
    by_branch: ids.map((id) => ({
      branch_id: id,
      branch_name: BRANCH_NAMES[id],
      active_students: BRANCH_FIGURES[id].active_students,
      present: BRANCH_FIGURES[id].present,
      collected_this_month: BRANCH_FIGURES[id].months[5],
    })),
  };
}

export function fixtureBalances(scope: FixtureScope): DashboardBalances {
  return {
    students_owing: figuresFor(scope).students_owing,
    top_owing: OWING.filter(inScope(scope)).slice(0, 5),
    owing_by_branch: branchesFor(scope).map((id) => ({
      branch_id: id,
      students_owing: BRANCH_FIGURES[id].students_owing,
    })),
  };
}
