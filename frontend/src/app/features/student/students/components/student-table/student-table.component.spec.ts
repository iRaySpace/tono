import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Student } from '../../../student.types';
import {
  StudentTableComponent,
  formatBirthdate,
  studentName,
} from './student-table.component';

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

describe('formatBirthdate', () => {

  it('formats an ISO date without going through Date', () => {
    expect(formatBirthdate('2010-03-05')).toBe('Mar 5, 2010');
  });

  it('keeps January 1 on January 1', () => {
    // The regression this function exists for: `new Date('2010-01-01')` parses
    // as UTC midnight, so every negative-offset timezone renders it as
    // December 31 of the previous year. A birthdate has no timezone.
    expect(formatBirthdate('2010-01-01')).toBe('Jan 1, 2010');
  });

  it('keeps December 31 on December 31', () => {
    expect(formatBirthdate('2010-12-31')).toBe('Dec 31, 2010');
  });

  it('drops a leading zero from the day', () => {
    expect(formatBirthdate('2010-07-04')).toBe('Jul 4, 2010');
  });

  it('renders an em dash for a null birthdate', () => {
    expect(formatBirthdate(null)).toBe('—');
  });
});

describe('studentName', () => {

  it('puts the last name first, matching the server ordering', () => {
    expect(studentName(student())).toBe('Reyes, Ana');
  });

  it('includes a middle name when there is one', () => {
    expect(studentName(student({ middle_name: 'Marie' }))).toBe('Reyes, Ana Marie');
  });
});

describe('StudentTableComponent', () => {

  let fixture: ComponentFixture<StudentTableComponent>;
  let component: StudentTableComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StudentTableComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StudentTableComponent);
    component = fixture.componentInstance;
  });

  it('renders one row per student, in the order given', () => {
    // The server orders by `last_name` then `first_name`. Re-sorting here would
    // make the order change under a filter round-trip for no visible reason.
    component.rows = [
      student({ id: 's1', last_name: 'Abad', first_name: 'Bea' }),
      student({ id: 's2', last_name: 'Zamora', first_name: 'Carlo' }),
    ];
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll('tbody tr td:first-child');
    expect(cells.length).toBe(2);
    expect(cells[0].textContent).toContain('Abad, Bea');
    expect(cells[1].textContent).toContain('Zamora, Carlo');
  });

  it('builds the avatar from the first and last name, skipping the middle', () => {
    // The shared avatar keeps two initials, so a middle name passed to it would
    // push the surname out.
    component.rows = [student({ first_name: 'Ana', middle_name: 'Marie', last_name: 'Reyes' })];
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-avatar-text').textContent.trim()).toBe('AR');
  });

  it('renders an em dash for every null column, never the string null', () => {
    component.rows = [student({ phone_no: null, birthdate: null, school: null })];
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('tbody tr');
    expect(row.textContent).not.toContain('null');
    // School, phone, birthdate — three dashes on a row with nothing optional set.
    expect(row.textContent.match(/—/g)?.length).toBe(3);
  });

  it('emits open when a row is clicked', () => {
    const row = student();
    component.rows = [row];
    fixture.detectChanges();

    let opened: Student | undefined;
    component.open.subscribe((value) => (opened = value));
    fixture.nativeElement.querySelector('tbody tr').click();

    expect(opened).toBe(row);
  });

  it('emits open on Enter', () => {
    const row = student();
    component.rows = [row];
    fixture.detectChanges();

    let opened: Student | undefined;
    component.open.subscribe((value) => (opened = value));
    fixture.nativeElement
      .querySelector('tbody tr')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(opened).toBe(row);
  });

  it('emits edit and remove from the row menu without opening the row', () => {
    // Without `stopPropagation` on the actions cell, using the menu would also
    // fire the row's own open handler and navigate away underneath it.
    const row = student();
    component.rows = [row];
    fixture.detectChanges();

    let opened: Student | undefined;
    let edited: Student | undefined;
    let removed: Student | undefined;
    component.open.subscribe((value) => (opened = value));
    component.edit.subscribe((value) => (edited = value));
    component.remove.subscribe((value) => (removed = value));

    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('[data-actions-cell] button'),
    );
    buttons.find((button) => button.textContent?.trim() === 'Edit')?.click();
    buttons.find((button) => button.textContent?.trim() === 'Delete')?.click();

    expect(edited).toBe(row);
    expect(removed).toBe(row);
    expect(opened).toBeUndefined();
  });

  it('has no branch column — GET /students returns plain students', () => {
    // `stripEmbeds` drops the enrollment embed server-side, so a branch column
    // here would need an N+1 of detail calls. Branches live on the detail page.
    component.rows = [student()];
    fixture.detectChanges();

    const headers: string[] = Array.from(
      fixture.nativeElement.querySelectorAll('thead th'),
    ).map((th) => (th as HTMLElement).textContent?.trim() ?? '');

    expect(headers).not.toContain('Branch');
    expect(headers).not.toContain('Branches');
  });
});
