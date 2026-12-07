import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { EnrollmentWithBranch } from '../../student/student.types';
import { Charge } from '../fee.types';
import { FeeService } from '../services/fee.service';
import { StudentFeesComponent } from './student-fees.component';

/** The Fees section: what it asks for, how it words a package, and that it says when it changed something. */
describe('StudentFeesComponent', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let listResult: () => Observable<{ items: Charge[]; meta: PageMeta }>;
  let fixture: ComponentFixture<StudentFeesComponent>;
  let section: StudentFeesComponent;
  let changes: number;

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

  const charge = (overrides: Partial<Charge> = {}): Charge => ({
    id: 'c1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    price_item_id: 'i1',
    kind: 'package',
    name: '8-lesson piano package',
    amount: '4500.00',
    currency: 'PHP',
    charged_on: '2026-11-03',
    lessons: 8,
    expires_on: '2026-12-31',
    note: null,
    charged_by: 'u1',
    charged_by_name: 'Liza Gomez',
    created_at: '2026-11-03T02:00:00Z',
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    lessons_used: 1,
    lessons_left: 7,
    expired: false,
    ...overrides,
  });

  function build(enrollments = [enrollment('e1', 'Main Campus')]) {
    TestBed.configureTestingModule({
      imports: [StudentFeesComponent],
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: { isAdmin: signal(true), organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }) },
        },
      ],
    });
    TestBed.overrideComponent(StudentFeesComponent, {
      set: { providers: [{ provide: FeeService, useValue: fees }] },
    });
    fixture = TestBed.createComponent(StudentFeesComponent);
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('enrollments', enrollments);
    section = fixture.componentInstance;
    changes = 0;
    section.changed.subscribe(() => (changes += 1));
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const buttons = () =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).map(
      (button) => button.textContent?.trim() ?? '',
    );

  beforeEach(() => {
    listResult = () => of({ items: [charge()], meta: { page: 1, limit: 10, total: 1 } });
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['listCharges', 'listItems', 'charge', 'voidCharge']);
    fees.listCharges.and.callFake(() => listResult());
    fees.listItems.and.returnValue(of({ items: [], meta: { page: 1, limit: 100, total: 0 } }));
  });

  it('asks for the first ten charges once, on load', () => {
    build();

    expect(fees.listCharges).toHaveBeenCalledOnceWith('s1', { page: 1, limit: 10 });
  });

  it('shows each charge with its item, kind, branch, amount and lessons', () => {
    listResult = () =>
      of({
        items: [
          charge(),
          charge({ id: 'c2', kind: 'fee', name: 'Registration fee', amount: '1500.00', lessons: null, lessons_left: null, lessons_used: null, expires_on: null }),
          charge({ id: 'c3', enrollment_id: 'gone', lessons_left: 2, expired: true, expires_on: '2026-10-05' }),
        ],
        meta: { page: 1, limit: 10, total: 3 },
      });
    build();

    expect(text()).toContain('8-lesson piano package');
    expect(text()).toContain('Lesson package');
    expect(text()).toContain('₱4,500.00');
    expect(text()).toContain('7 of 8 left · expires Dec 31');
    expect(text()).toContain('Expired Oct 5 · 2 unused');
    expect(section.view().map((row) => row.branch)).toEqual(['Main Campus', 'Main Campus', '—']);
    expect(section.view()[1].lessons).toBe('—');
  });

  it('after a charge, reloads page one, says what was charged, and tells the page', () => {
    build();

    section.onCharged(charge({ id: 'c9', name: 'Registration fee', amount: '1500.00', kind: 'fee' }));

    expect(fees.listCharges.calls.mostRecent().args).toEqual(['s1', { page: 1, limit: 10 }]);
    expect(section.notice()).toBe('Charged ₱1,500.00 for Registration fee at Main Campus.');
    expect(changes).toBe(1);
  });

  it('after a void, replaces the row where it stands and tells the page', () => {
    build();

    section.onVoided(charge({ voided_at: '2026-11-04T01:00:00Z', voided_by_name: 'Rosa Lim', void_reason: 'Charged twice' }));
    fixture.detectChanges();

    expect(fees.listCharges).toHaveBeenCalledTimes(1);
    expect(text()).toContain('by Rosa Lim: Charged twice');
    expect(fixture.nativeElement.querySelector('td.line-through')).not.toBeNull();
    expect(changes).toBe(1);
  });

  it('offers Void on every standing charge, and no Add charge without an enrollment', () => {
    build();
    expect(buttons().filter((label) => label === 'Void').length).toBe(1);

    TestBed.resetTestingModule();
    listResult = () => of({ items: [], meta: { page: 1, limit: 10, total: 0 } });
    build([]);
    expect(buttons()).not.toContain('Add charge');
    expect(text()).toContain('Enroll Ana Reyes at a branch first.');
  });

  it('shows a 403 in the server’s words with no Try again', () => {
    listResult = () => throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403));
    build();

    expect(text()).toContain('Account has no branch assignments');
    expect(buttons()).not.toContain('Try again');
  });
});
