import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../core/http/api.types';
import { SessionStore } from '../../../core/auth/session.store';
import { BranchService } from '../../branch/services/branch.service';
import { StudentBalanceComponent } from '../../payment/student-balance/student-balance.component';
import { StudentFeesComponent } from '../../payment/student-fees/student-fees.component';
import { StudentPaymentsComponent } from '../../payment/student-payments/student-payments.component';
import { EnrollmentWithBranch, Student, StudentDetail } from '../student.types';
import { StudentService } from '../services/student.service';
import { StudentDetailPage } from './student-detail.page';

/** Stands in for the Payments section, which brings its own requests. */
@Component({ selector: 'app-student-payments', template: '' })
class StubStudentPayments {
  readonly studentId = input('');
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);
  readonly changed = output<void>();
}

/** Stands in for the Fees section. */
@Component({ selector: 'app-student-fees', template: '' })
class StubStudentFees {
  readonly studentId = input('');
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);
  readonly changed = output<void>();
}

/** Stands in for the Balance section, counting the reloads the page asks for. */
@Component({ selector: 'app-student-balance', template: '', exportAs: 'balance' })
class StubStudentBalance {
  readonly studentId = input('');
  readonly studentName = input('');
  readonly enrollments = input<EnrollmentWithBranch[]>([]);
  reloads = 0;
  reload() {
    this.reloads += 1;
  }
}

/**
 * One student, and the merge that keeps both relationships alive.
 *
 * `GET /students/:id` answers with a `StudentDetail` — the student plus
 * `branches` and `guardians`. `PATCH /students/:id` answers with a **plain
 * `Student`**. Assigning that response over the loaded detail would drop both
 * arrays and empty two sections of this page, silently, on a successful save.
 */
describe('StudentDetailPage', () => {

  let getResult: () => Observable<StudentDetail>;
  let routeId: string;

  const student = (overrides: Partial<Student> = {}): Student => ({
    id: 's1',
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  const detail = (overrides: Partial<StudentDetail> = {}): StudentDetail => ({
    ...student(),
    branches: [
      {
        id: 'e1',
        organization_id: 'org1',
        student_id: 's1',
        branch_id: 'b1',
        branch_name: 'Main Campus',
        status: 'active',
        enrolled_at: '2026-01-05',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ],
    guardians: [
      {
        id: 'g1',
        organization_id: 'org1',
        first_name: 'Nena',
        middle_name: null,
        last_name: 'Reyes',
        phone_no: '+639171234567',
        email: null,
        line_1: null,
        line_2: null,
        city_town: null,
        province: null,
        zip_code: null,
        country: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        relationship: 'mother',
        is_primary: true,
      },
    ],
    ...overrides,
  });

  function build() {
    TestBed.configureTestingModule({
      imports: [StudentDetailPage],
      providers: [
        { provide: StudentService, useValue: { get: () => getResult() } },
        {
          provide: BranchService,
          useValue: { list: () => of({ items: [], meta: { page: 1, limit: 100, total: 0 } }) },
        },
        { provide: SessionStore, useValue: { isAdmin: signal(true) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => routeId } } },
        },
      ],
    });

    TestBed.overrideComponent(StudentDetailPage, {
      remove: { imports: [StudentPaymentsComponent, StudentFeesComponent, StudentBalanceComponent] },
      add: { imports: [StubStudentPayments, StubStudentFees, StubStudentBalance] },
    });

    const fixture = TestBed.createComponent(StudentDetailPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    routeId = 's1';
    getResult = () => of(detail());
  });

  it('loads the student named in the route', () => {
    const page = build().componentInstance;

    expect(page.student()?.id).toBe('s1');
    expect(page.notFound()).toBe(false);
  });

  it('renders both relationships read-only, with no control that writes', () => {
    const fixture = build();
    const text: string = fixture.nativeElement.textContent;

    expect(text).toContain('Main Campus');
    expect(text).toContain('Nena Reyes');

    // Enrolling, unenrolling, linking and detaching are the next two modules.
    const labels: string[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ).map((button) => (button as HTMLElement).textContent?.trim().toLowerCase() ?? '');

    expect(labels.some((label) => label.includes('enrol'))).toBe(false);
    expect(labels.some((label) => label.includes('unenrol'))).toBe(false);
    expect(labels.some((label) => label.includes('add guardian'))).toBe(false);
    expect(labels.some((label) => label.includes('detach'))).toBe(false);
  });

  it('keeps branches and guardians when a save returns a plain student', () => {
    // The regression this page's merge exists for.
    const page = build().componentInstance;

    page.onSaved(student({ first_name: 'Anna' }));

    expect(page.student()?.first_name).toBe('Anna');
    expect(page.student()?.branches.length).toBe(1);
    expect(page.student()?.guardians.length).toBe(1);
  });

  it('renders a sentence for an empty section rather than a blank area', () => {
    getResult = () => of(detail({ branches: [], guardians: [] }));

    const fixture = build();
    const text: string = fixture.nativeElement.textContent;

    expect(text).toContain('Not enrolled at any branch yet');
    expect(text).toContain('No guardians linked yet');
  });

  it('renders a 404 as "not found", never as forbidden', () => {
    // Another school's student, and a student at branches this person is not
    // assigned to, are the same 404 by design. The id space must not confirm
    // records the caller may not see.
    getResult = () => throwError(() => new ApiError('Student not found', 'NOT_FOUND', 404));

    const fixture = build();
    const page = fixture.componentInstance;

    expect(page.notFound()).toBe(true);
    expect(fixture.nativeElement.textContent.toLowerCase()).not.toContain('forbidden');
  });

  it('renders a 403 as the no-branches state, not as not-found', () => {
    getResult = () =>
      throwError(
        () => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403),
      );

    const page = build().componentInstance;

    expect(page.notAssigned()).toBe(true);
    expect(page.notFound()).toBe(false);
  });

  it('reports any other failure as an error with a retry', () => {
    getResult = () => throwError(() => new ApiError('Broke', 'INTERNAL_ERROR', 500));

    const page = build().componentInstance;

    expect(page.errorMessage()).toBe('Broke');
    expect(page.notFound()).toBe(false);
    expect(page.notAssigned()).toBe(false);
  });

  it('hands the Payments section the loaded student and their enrollments', () => {
    const fixture = build();
    const section = fixture.debugElement.query(By.directive(StubStudentPayments))
      .componentInstance as StubStudentPayments;

    expect(section.studentId()).toBe('s1');
    expect(section.studentName()).toBe('Ana Reyes');
    expect(section.enrollments().map((enrollment) => enrollment.id)).toEqual(['e1']);
  });

  it('puts Balance, Fees and Payments in that order, each with the student', () => {
    const fixture = build();
    const order = Array.from(
      fixture.nativeElement.querySelectorAll('app-student-balance, app-student-fees, app-student-payments') as NodeListOf<HTMLElement>,
    ).map((element) => element.tagName.toLowerCase());

    expect(order).toEqual(['app-student-balance', 'app-student-fees', 'app-student-payments']);
    const fees = fixture.debugElement.query(By.directive(StubStudentFees)).componentInstance as StubStudentFees;
    expect(fees.enrollments().map((enrollment) => enrollment.id)).toEqual(['e1']);
  });

  it('reloads the Balance when Fees or Payments change something', () => {
    const fixture = build();
    const balance = fixture.debugElement.query(By.directive(StubStudentBalance)).componentInstance as StubStudentBalance;
    const fees = fixture.debugElement.query(By.directive(StubStudentFees)).componentInstance as StubStudentFees;
    const payments = fixture.debugElement.query(By.directive(StubStudentPayments)).componentInstance as StubStudentPayments;

    fees.changed.emit();
    payments.changed.emit();

    expect(balance.reloads).toBe(2);
  });

  it('renders an em dash for every null column', () => {
    const fixture = build();
    const text: string = fixture.nativeElement.textContent;

    expect(text).not.toContain('null');
    expect(text).toContain('—');
  });
});
