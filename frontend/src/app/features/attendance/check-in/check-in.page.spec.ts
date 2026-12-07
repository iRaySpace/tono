import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../core/http/api.types';
import { NOW } from '../../../core/time/school-day';
import { Branch } from '../../branch/branch.types';
import { BranchService } from '../../branch/services/branch.service';
import { Student } from '../../student/student.types';
import { AttendanceMark, AttendanceStatus, MarkInput } from '../attendance.types';
import { AttendanceService } from '../services/attendance.service';
import { CheckInPage } from './check-in.page';

/**
 * The front desk's screen. What matters most is what happens around a single
 * press of Check in: one request, the search ready for the next arrival, an
 * Undo that puts back exactly what was there — and the day being the school's,
 * even across midnight.
 */
describe('CheckInPage', () => {

  let attendance: jasmine.SpyObj<AttendanceService>;
  let branchService: jasmine.SpyObj<BranchService>;
  let now: Date;

  const STAMP = '2026-11-01T00:00:00Z';

  const branch = (id: string, name: string): Branch => ({
    id,
    organization_id: 'org1',
    branch_name: name,
    phone_no: null,
    email: null,
    line_1: '1 Rizal Street',
    line_2: null,
    city_town: 'Manila',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: STAMP,
    updated_at: STAMP,
  });

  const student = (id: string, first: string, last: string): Student => ({
    id,
    organization_id: 'org1',
    first_name: first,
    middle_name: null,
    last_name: last,
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: STAMP,
    updated_at: STAMP,
  });

  const ana = student('s1', 'Ana', 'Reyes');
  const sofia = student('s2', 'Sofía', 'Peña');

  const mark = (
    studentId: string,
    status: AttendanceStatus = 'present',
    overrides: Partial<AttendanceMark> = {},
  ): AttendanceMark => ({
    id: `m-${studentId}`,
    organization_id: 'org1',
    enrollment_id: `e-${studentId}`,
    student_id: studentId,
    branch_id: 'b1',
    date: '2026-11-03',
    status,
    note: null,
    // 3:44 p.m. in Manila.
    marked_at: '2026-11-03T07:44:00Z',
    marked_by: 'p1',
    marked_by_name: 'Rosa Lim',
    student_first_name: 'Former',
    student_last_name: 'Student',
    created_at: '2026-11-03T07:44:00Z',
    updated_at: '2026-11-03T07:44:00Z',
    ...overrides,
  });

  const meta: PageMeta = { page: 1, limit: 100, total: 1 };

  function build(): ComponentFixture<CheckInPage> {
    TestBed.configureTestingModule({
      imports: [CheckInPage],
      providers: [
        { provide: AttendanceService, useValue: attendance },
        { provide: BranchService, useValue: branchService },
        {
          provide: SessionStore,
          useValue: { organization: signal({ timezone: 'Asia/Manila', locale: 'en-US' }) },
        },
        { provide: NOW, useValue: () => now },
      ],
    });

    const fixture = TestBed.createComponent(CheckInPage);
    fixture.detectChanges();
    return fixture;
  }

  function press(fixture: ComponentFixture<CheckInPage>, label: string) {
    const buttons = [...fixture.nativeElement.querySelectorAll('button')] as HTMLButtonElement[];
    const button = buttons.find((candidate) => candidate.textContent?.includes(label));
    if (!button) throw new Error(`No button labelled "${label}"`);
    button.click();
    fixture.detectChanges();
  }

  beforeEach(() => {
    // 3 p.m. in Manila on Nov 3.
    now = new Date('2026-11-03T07:00:00Z');

    attendance = jasmine.createSpyObj<AttendanceService>('AttendanceService', [
      'roster',
      'day',
      'mark',
      'clear',
    ]);
    branchService = jasmine.createSpyObj<BranchService>('BranchService', ['list']);

    branchService.list.and.returnValue(of({ items: [branch('b1', 'Main Campus')], meta }));
    attendance.roster.and.returnValue(of([ana, sofia]));
    attendance.day.and.returnValue(of([]));
    attendance.mark.and.callFake((_branchId: string, _date: string, studentId: string, input: MarkInput) =>
      of(mark(studentId, input.status, { note: input.note ?? null })),
    );
    attendance.clear.and.returnValue(of(undefined));
  });

  it('loads the first branch: its whole roster, and today at the school', () => {
    build();

    expect(attendance.roster).toHaveBeenCalledOnceWith('b1');
    expect(attendance.day).toHaveBeenCalledOnceWith('b1', '2026-11-03');
  });

  it('searches the roster in the browser, ignoring case and accents', () => {
    const page = build().componentInstance;

    page.query.set('PENA');

    expect(page.results().map((row) => row.student.id)).toEqual(['s2']);
    expect(attendance.roster).toHaveBeenCalledTimes(1);
  });

  it('shows at most six results and counts the rest', () => {
    attendance.roster.and.returnValue(
      of(Array.from({ length: 8 }, (_, index) => student(`s${index}`, 'Student', `Number${index}`))),
    );
    const page = build().componentInstance;

    page.query.set('student');

    expect(page.results().length).toBe(6);
    expect(page.moreMatches()).toBe(2);
  });

  it('checks a student in with one request, clears the search and offers Undo', () => {
    const fixture = build();
    const page = fixture.componentInstance;
    page.query.set('ana');
    fixture.detectChanges();

    press(fixture, 'Check in');

    expect(attendance.mark).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1', {
      status: 'present',
      note: null,
    });
    expect(page.query()).toBe('');
    expect(page.todaysMarks().map((m) => m.student_id)).toEqual(['s1']);
    // ICU puts a narrow no-break space before the day period; compare words.
    expect(page.notice()?.text.replace(/\s/g, ' ')).toBe('Ana Reyes checked in at 3:44 PM.');
    expect(page.notice()?.undo?.previous).toBeNull();
  });

  it('does not send a second check-in while the first is in flight', () => {
    attendance.mark.and.returnValue(new Subject<AttendanceMark>());
    const page = build().componentInstance;

    page.checkIn(ana);
    page.checkIn(ana);

    expect(attendance.mark).toHaveBeenCalledTimes(1);
  });

  it('undoes a fresh check-in by clearing the mark', () => {
    const page = build().componentInstance;
    page.checkIn(ana);

    page.undo();

    expect(attendance.clear).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1');
    expect(page.marks()).toEqual([]);
    expect(page.notice()?.text).toBe('Undone.');
  });

  it('undoes a check-in over an earlier mark by putting that mark back', () => {
    attendance.day.and.returnValue(of([mark('s1', 'absent', { note: 'Fever' })]));
    const page = build().componentInstance;
    page.checkIn(ana);
    attendance.mark.calls.reset();

    page.undo();

    expect(attendance.mark).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1', {
      status: 'absent',
      note: 'Fever',
    });
    expect(page.markByStudent().get('s1')?.status).toBe('absent');
  });

  it('records what the dialog saved, with its own Undo', () => {
    const page = build().componentInstance;
    page.openDialog(ana);

    page.onMarkChanged({
      date: '2026-11-03',
      previous: null,
      mark: mark('s1', 'absent', { note: 'Fever' }),
    });

    expect(page.dialogStudent()).toBeNull();
    expect(page.notice()?.text).toBe('Ana Reyes marked absent for today.');
    expect(page.notice()?.undo?.studentId).toBe('s1');
  });

  it('lists today newest first, falling back to the mark’s own name', () => {
    attendance.day.and.returnValue(
      of([
        mark('s1', 'present', { marked_at: '2026-11-03T07:02:00Z' }),
        mark('s2', 'present', { marked_at: '2026-11-03T07:41:00Z' }),
        mark('s9', 'absent', { marked_at: '2026-11-03T05:15:00Z' }),
      ]),
    );
    const page = build().componentInstance;

    expect(page.todaysMarks().map((m) => m.student_id)).toEqual(['s2', 's1', 's9']);
    // s9 has left the branch since; the mark still knows who they were.
    expect(page.nameOf(page.todaysMarks()[2])).toBe('Former Student');
  });

  it('shows the no-branches state, without Retry, on a 403', () => {
    branchService.list.and.returnValue(
      throwError(() => new ApiError('Account has no branch assignments', 'FORBIDDEN', 403)),
    );
    const fixture = build();

    expect(fixture.componentInstance.notAssigned()).toBeTrue();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('No branches assigned to you yet');
    expect(text).not.toContain('Try again');
  });

  it('leaves the marks as they were when a write fails, and says why', () => {
    attendance.mark.and.returnValue(
      throwError(() => new ApiError('You do not have access to this branch', 'FORBIDDEN', 403)),
    );
    const page = build().componentInstance;

    page.checkIn(ana);

    expect(page.marks()).toEqual([]);
    expect(page.notice()?.tone).toBe('error');
    expect(page.notice()?.text).toContain('not assigned to this branch');
    expect(page.pending().has('s1')).toBeFalse();
  });

  it('loads the new day instead of writing once midnight has passed at the school', () => {
    now = new Date('2026-11-03T15:59:00Z'); // 11:59 p.m. in Manila
    const page = build().componentInstance;
    expect(page.day()).toBe('2026-11-03');

    now = new Date('2026-11-03T16:01:00Z'); // 12:01 a.m. on the 4th
    page.checkIn(ana);

    expect(attendance.mark).not.toHaveBeenCalled();
    expect(attendance.day).toHaveBeenCalledWith('b1', '2026-11-04');
    expect(page.day()).toBe('2026-11-04');
    expect(page.notice()?.tone).toBe('info');
  });
});
