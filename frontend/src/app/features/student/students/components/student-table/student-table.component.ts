import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TableDropdownComponent } from '../../../../../shared/components/common/table-dropdown/table-dropdown.component';
import { AvatarTextComponent } from '../../../../../shared/components/ui/avatar/avatar-text.component';
import { Student } from '../../../student.types';

/**
 * The rows, and nothing else. No HTTP, no query state, no opinion about what an
 * empty list means — `students.page` owns all of that and renders the card
 * around this table.
 *
 * Unlike `branch-table` there is no `canWrite` input. `studentRouter` carries
 * **no role gate at all**: both admin and staff work with students, and the
 * difference is *which* students, which `applyScope` settles server-side. A
 * client-side rule here would hide controls the server would happily honour.
 *
 * There is no branch column and cannot be one: `GET /students` returns plain
 * students because `stripEmbeds` drops the enrollment embed server-side.
 * Branches are on the detail page, where one request carries them.
 */
@Component({
  selector: 'app-student-table',
  imports: [AvatarTextComponent, TableDropdownComponent],
  templateUrl: './student-table.component.html',
})
export class StudentTableComponent {

  @Input({ required: true }) rows: Student[] = [];

  /** The whole row opens the student. */
  @Output() open = new EventEmitter<Student>();
  @Output() edit = new EventEmitter<Student>();
  @Output() remove = new EventEmitter<Student>();

  readonly studentName = studentName;
  readonly formatBirthdate = formatBirthdate;

  /**
   * Space activates a `role="button"` too, but its default is to scroll the
   * page — so the key has to be swallowed before it acts.
   */
  onRowKeydownSpace(event: Event, student: Student) {
    event.preventDefault();
    this.open.emit(student);
  }
}

/**
 * `Reyes, Ana Marie` — last name first, because that is the order the server
 * sorts by (`last_name`, then `first_name`). A list sorted one way and labelled
 * another reads as broken sorting.
 */
export function studentName(student: Student): string {
  const given = [student.first_name, student.middle_name].filter(Boolean).join(' ');
  return `${student.last_name}, ${given}`;
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * `2010-03-05` → `Mar 5, 2010`, by splitting the string.
 *
 * **Never through `Date`.** `new Date('2010-01-01')` parses as UTC midnight, so
 * every negative-offset timezone renders that birthdate as December 31, 2009 —
 * a bug that is invisible to whoever writes it and wrong for half the world. A
 * birthdate is a plain calendar date with no time and no zone, and the string
 * already says exactly what it means.
 */
export function formatBirthdate(birthdate: string | null): string {
  if (!birthdate) return '—';

  const [year, month, day] = birthdate.split('-');
  const name = MONTHS[Number(month) - 1];

  // Anything that is not the shape the server promises is shown verbatim rather
  // than as `undefined NaN, ...`.
  if (!name || !year || !day) return birthdate;

  return `${name} ${Number(day)}, ${year}`;
}
