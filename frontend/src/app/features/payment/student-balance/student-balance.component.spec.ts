import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { EnrollmentWithBranch } from '../../student/student.types';
import { StudentBalance } from '../fee.types';
import { FeeService } from '../services/fee.service';
import { StudentBalanceComponent } from './student-balance.component';

/** The Balance section: one read, the server's numbers in words, and a reload on request. */
describe('StudentBalanceComponent', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let answer: () => Observable<StudentBalance>;
  let fixture: ComponentFixture<StudentBalanceComponent>;
  let section: StudentBalanceComponent;

  const enrollment = (id: string, name: string): EnrollmentWithBranch => ({
    id,
    organization_id: 'org1',
    student_id: 's1',
    branch_id: `b-${id}`,
    branch_name: name,
    status: 'active',
    enrolled_at: '2026-01-05',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const balance = (overrides: Partial<StudentBalance> = {}): StudentBalance => ({
    currency: 'PHP',
    owes: '1500.00',
    enrollments: [
      { enrollment_id: 'e1', charged: '40200.00', paid: '38700.00', owes: '1500.00', lessons_left: 7, next_expiry: '2026-12-31' },
      { enrollment_id: 'e2', charged: '6000.00', paid: '6500.00', owes: '-500.00', lessons_left: 0, next_expiry: null },
    ],
    ...overrides,
  });

  function build() {
    TestBed.configureTestingModule({
      imports: [StudentBalanceComponent],
      providers: [{ provide: SessionStore, useValue: { organization: signal({ locale: 'en-PH' }) } }],
    });
    TestBed.overrideComponent(StudentBalanceComponent, {
      set: { providers: [{ provide: FeeService, useValue: fees }] },
    });
    fixture = TestBed.createComponent(StudentBalanceComponent);
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('enrollments', [enrollment('e1', 'Main Campus'), enrollment('e2', 'Makati')]);
    fixture.detectChanges();
    section = fixture.componentInstance;
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const cells = (index: number) =>
    Array.from(fixture.nativeElement.querySelectorAll('tbody tr')[index].querySelectorAll('th, td') as NodeListOf<HTMLElement>).map(
      (cell) => cell.textContent!.trim(),
    );

  beforeEach(() => {
    answer = () => of(balance());
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['balance']);
    fees.balance.and.callFake(() => answer());
  });

  it('asks once for the balance', () => {
    build();

    expect(fees.balance).toHaveBeenCalledOnceWith('s1');
  });

  it('leads with what is owed, and gives each branch its row', () => {
    build();

    expect(text()).toContain('Owes ₱1,500.00');
    expect(cells(0)).toEqual(['Main Campus', '₱40,200.00', '₱38,700.00', '₱1,500.00', '7 left · next expiry Dec 31']);
    expect(cells(1)).toEqual(['Makati', '₱6,000.00', '₱6,500.00', '₱500.00 credit', 'None']);
  });

  it('says in credit, or paid up, off the sign of the total', () => {
    answer = () => of(balance({ owes: '-500.00' }));
    build();
    expect(text()).toContain('In credit ₱500.00');

    TestBed.resetTestingModule();
    answer = () => of(balance({ owes: '0.00' }));
    build();
    expect(text()).toContain('Balance Paid up');
  });

  it('asks again when the page says something changed', () => {
    build();

    section.reload();

    expect(fees.balance).toHaveBeenCalledTimes(2);
  });

  it('shows a failure with Try again, and a 403 without', () => {
    answer = () => throwError(() => new ApiError('Broke', 'INTERNAL_ERROR', 500));
    build();
    expect(text()).toContain('We could not load the balance.');
    expect(text()).toContain('Try again');

    TestBed.resetTestingModule();
    answer = () => throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    build();
    expect(text()).toContain('Account has no branch assignments');
    expect(text()).not.toContain('Try again');
  });
});
