import { TestBed } from '@angular/core/testing';
import { Branch } from '../../../branch.types';
import { BranchTableComponent } from './branch-table.component';

/**
 * Clicking a row opens it for editing — but the row is not the only thing in
 * it. The `⋯` menu lives inside a cell, so a naive row handler fires as well
 * whenever the menu is used, and "open the menu" turns into "open the menu and
 * the edit modal behind it".
 */
describe('BranchTableComponent', () => {

  const branch: Branch = {
    id: 'b1',
    organization_id: 'org1',
    branch_name: 'Main Campus',
    phone_no: null,
    email: null,
    line_1: '12 Wilson Street',
    line_2: null,
    city_town: 'San Juan',
    province: 'Metro Manila',
    zip_code: null,
    country: 'Philippines',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  function render(canWrite: boolean) {
    TestBed.configureTestingModule({ imports: [BranchTableComponent] });
    const fixture = TestBed.createComponent(BranchTableComponent);
    fixture.componentInstance.rows = [branch];
    fixture.componentInstance.canWrite = canWrite;
    fixture.detectChanges();
    return fixture;
  }

  it('opens the branch when its row is clicked', () => {
    const fixture = render(true);
    const emitted = spyOn(fixture.componentInstance.edit, 'emit');

    fixture.nativeElement.querySelector('tbody tr').click();

    expect(emitted).toHaveBeenCalledWith(branch);
  });

  it('does not open the branch when the row menu is used', () => {
    // The actions cell stops the click, so opening `⋯` does not also fire the
    // row. Without this the menu is unusable: the modal covers it instantly.
    const fixture = render(true);
    const emitted = spyOn(fixture.componentInstance.edit, 'emit');

    fixture.nativeElement.querySelector('[data-actions-cell]').click();

    expect(emitted).not.toHaveBeenCalled();
  });

  it('leaves rows inert for someone who cannot edit', () => {
    // A row that looks clickable and answers with a 403 is worse than a row
    // that never invited the click.
    const fixture = render(false);
    const emitted = spyOn(fixture.componentInstance.edit, 'emit');

    fixture.nativeElement.querySelector('tbody tr').click();

    expect(emitted).not.toHaveBeenCalled();
  });

  it('gives an editable row keyboard access, and a read-only row none', () => {
    const editable = render(true).nativeElement.querySelector('tbody tr');
    expect(editable.getAttribute('tabindex')).toBe('0');
    expect(editable.getAttribute('role')).toBe('button');

    TestBed.resetTestingModule();
    const readOnly = render(false).nativeElement.querySelector('tbody tr');
    expect(readOnly.getAttribute('tabindex')).toBeNull();
    expect(readOnly.getAttribute('role')).toBeNull();
  });

  it('opens the branch on Enter', () => {
    const fixture = render(true);
    const emitted = spyOn(fixture.componentInstance.edit, 'emit');

    fixture.nativeElement
      .querySelector('tbody tr')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(emitted).toHaveBeenCalledWith(branch);
  });
});
