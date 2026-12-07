import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ApiError } from '../../../../../core/http/api.types';
import { Student } from '../../../../student/student.types';
import { AttendanceMark, MarkInput } from '../../../attendance.types';
import { AttendanceService } from '../../../services/attendance.service';
import { MarkChange, MarkDialogComponent } from './mark-dialog.component';

/**
 * Everything that is not a plain check-in. The rules worth pinning: nothing is
 * preselected for a student with no mark, a reason only travels with absent or
 * excused, and what the dialog emits is enough for the page to undo it.
 */
describe('MarkDialogComponent', () => {

  let attendance: jasmine.SpyObj<AttendanceService>;
  let fixture: ComponentFixture<MarkDialogComponent>;
  let dialog: MarkDialogComponent;
  let emitted: MarkChange[];

  const STAMP = '2026-11-03T07:44:00Z';

  const ana: Student = {
    id: 's1',
    organization_id: 'org1',
    first_name: 'Ana',
    middle_name: null,
    last_name: 'Reyes',
    phone_no: null,
    birthdate: null,
    school: null,
    created_at: STAMP,
    updated_at: STAMP,
  };

  const mark = (overrides: Partial<AttendanceMark> = {}): AttendanceMark => ({
    id: 'm1',
    organization_id: 'org1',
    enrollment_id: 'e1',
    student_id: 's1',
    branch_id: 'b1',
    date: '2026-11-03',
    status: 'present',
    note: null,
    marked_at: STAMP,
    marked_by: 'p1',
    marked_by_name: 'Rosa Lim',
    student_first_name: 'Ana',
    student_last_name: 'Reyes',
    created_at: STAMP,
    updated_at: STAMP,
    ...overrides,
  });

  function open(current: AttendanceMark | null = null) {
    fixture.componentRef.setInput('student', ana);
    fixture.componentRef.setInput('current', current);
    fixture.componentRef.setInput('branchId', 'b1');
    fixture.componentRef.setInput('branchName', 'Main Campus');
    fixture.componentRef.setInput('date', '2026-11-03');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  beforeEach(() => {
    attendance = jasmine.createSpyObj<AttendanceService>('AttendanceService', ['mark', 'clear']);
    attendance.mark.and.callFake((_branchId: string, _date: string, _studentId: string, input: MarkInput) =>
      of(mark({ status: input.status, note: input.note ?? null })),
    );
    attendance.clear.and.returnValue(of(undefined));

    TestBed.configureTestingModule({
      imports: [MarkDialogComponent],
      providers: [{ provide: AttendanceService, useValue: attendance }],
    });

    fixture = TestBed.createComponent(MarkDialogComponent);
    dialog = fixture.componentInstance;
    emitted = [];
    dialog.changed.subscribe((change) => emitted.push(change));
  });

  it('opens prefilled from the current mark', () => {
    open(mark({ status: 'absent', note: 'Fever' }));

    expect(dialog.status).toBe('absent');
    expect(dialog.note.value).toBe('Fever');
  });

  it('preselects nothing for a student with no mark, and sends nothing without a status', () => {
    open();
    expect(dialog.status).toBeNull();

    dialog.save();
    fixture.detectChanges();

    expect(attendance.mark).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Choose present, absent or excused.');
  });

  it('sends a trimmed reason with absent', () => {
    open();
    dialog.pick('absent');
    dialog.note.setValue('  Fever, mother called  ');

    dialog.save();

    expect(attendance.mark).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1', {
      status: 'absent',
      note: 'Fever, mother called',
    });
  });

  it('drops the reason when the status becomes present', () => {
    open(mark({ status: 'absent', note: 'Fever' }));
    dialog.pick('present');

    dialog.save();

    expect(attendance.mark).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1', {
      status: 'present',
      note: null,
    });
  });

  it('emits the saved mark along with the one it replaced', () => {
    const before = mark({ status: 'absent' });
    open(before);
    dialog.pick('excused');

    dialog.save();

    expect(emitted.length).toBe(1);
    expect(emitted[0].previous).toBe(before);
    expect(emitted[0].mark?.status).toBe('excused');
  });

  it('removes a mark with a DELETE and emits no mark', () => {
    const before = mark();
    open(before);

    dialog.remove();

    expect(attendance.clear).toHaveBeenCalledOnceWith('b1', '2026-11-03', 's1');
    expect(emitted).toEqual([{ date: '2026-11-03', previous: before, mark: null }]);
  });

  it('stays open and says why when a save fails', () => {
    attendance.mark.and.returnValue(
      throwError(() => new ApiError('Enrollment is not active', 'CONFLICT', 409)),
    );
    open();
    dialog.pick('present');

    dialog.save();

    expect(emitted).toEqual([]);
    expect(dialog.errorMessage).toBe("Ana Reyes's enrollment at this branch is not active.");
  });

  it('keeps a half-typed reason when an unrelated input changes', () => {
    open(mark({ status: 'absent', note: 'Fever' }));
    dialog.note.setValue('Fever, mother called');

    fixture.componentRef.setInput('branchName', 'Main Campus (renamed)');
    fixture.detectChanges();

    expect(dialog.note.value).toBe('Fever, mother called');
  });
});
