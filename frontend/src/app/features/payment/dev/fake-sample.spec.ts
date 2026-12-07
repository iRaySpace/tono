import { EnrollmentStatus, StudentDetail } from '../../student/student.types';
import { Ledger } from './fake-ledger';
import { fillSample, isEmptyLedger } from './fake-sample';

/** The sample data `fakePaymentsSample` puts in: once, against real enrollments, with a spread of balances. */
describe('fillSample', () => {

  const TODAY = '2026-11-06';

  const empty = (): Ledger => ({
    organizationId: 'org1',
    payments: {},
    charges: {},
    priceItems: [],
    sequence: 0,
    sampled: false,
  });

  const student = (id: string, statuses: EnrollmentStatus[]): StudentDetail => ({
    id,
    organization_id: 'org1',
    first_name: id,
    middle_name: null,
    last_name: 'Sample',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    branches: statuses.map((status, index) => ({
      id: `${id}-e${index}`,
      organization_id: 'org1',
      student_id: id,
      branch_id: `b${index}`,
      branch_name: `Branch ${index}`,
      status,
      enrolled_at: '2026-01-05',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    })),
    guardians: [],
  });

  /** Test-side arithmetic only, to read back what the plans add up to. */
  const owes = (book: Ledger, id: string) => {
    const cents = (amount: string) => Math.round(Number(amount) * 100);
    const charged = (book.charges[id] ?? []).reduce((sum, s) => sum + cents(s.charge.amount), 0);
    const paid = (book.payments[id] ?? []).reduce((sum, s) => sum + cents(s.payment.amount), 0);
    return (charged - paid) / 100;
  };

  it('gives students six kinds of balance in turn', () => {
    const book = empty();
    const students = ['s1', 's2', 's3', 's4', 's5', 's6'].map((id) => student(id, ['active']));

    fillSample(book, students, TODAY, 'PHP');

    expect(students.map((s) => owes(book, s.id))).toEqual([1500, 0, 4500, -500, 3600, 0]);
    expect(book.payments['s5']).toBeUndefined();
    expect(book.sampled).toBe(true);
  });

  it('charges from a sample price list, without doubling an item the school has', () => {
    const book = empty();
    book.priceItems.push({
      id: 'mine', organization_id: 'org1', kind: 'fee', name: 'Registration fee', price: '2000.00', currency: 'PHP',
      lessons: null, valid_for: null, valid_unit: null, charge_count: 0, archived_at: null,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    });

    fillSample(book, [student('s1', ['active'])], TODAY, 'PHP');

    expect(book.priceItems.filter((item) => item.name === 'Registration fee').length).toBe(1);
    expect(book.priceItems.length).toBe(7);
    expect(book.charges['s1'].map((s) => s.charge.price_item_id)).toContain('mine');
  });

  it('uses the active enrollment, passes over a student with none, and dates nothing after today', () => {
    const book = empty();

    fillSample(book, [student('s1', ['inactive', 'active']), student('s0', [])], TODAY, 'PHP');

    expect(book.charges['s1'].every((s) => s.charge.enrollment_id === 's1-e1' && s.branchId === 'b1')).toBe(true);
    expect(book.charges['s0']).toBeUndefined();
    expect(book.charges['s1'].every((s) => s.charge.charged_on <= TODAY)).toBe(true);
    expect(book.charges['s1'].every((s) => s.charge.note === 'Sample data')).toBe(true);
  });

  it('knows an empty ledger from one with something in it', () => {
    const book = empty();
    expect(isEmptyLedger(book)).toBe(true);

    fillSample(book, [student('s1', ['active'])], TODAY, 'PHP');
    expect(isEmptyLedger(book)).toBe(false);
  });
});
