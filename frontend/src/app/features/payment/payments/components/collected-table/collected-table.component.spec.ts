import { TestBed } from '@angular/core/testing';
import { PaymentSummary, SummaryBranch } from '../../../payment.types';
import { CollectedTableComponent, collectedTable } from './collected-table.component';

/**
 * "Month by month": which columns there are, and that every amount on it is
 * the server's string. The totals here deliberately disagree with the cells,
 * so a table that added anything up would show it.
 */
describe('CollectedTableComponent', () => {

  const MAIN: SummaryBranch = { branch_id: 'b1', branch_name: 'Main Campus', total: '300.00' };
  const MAKATI: SummaryBranch = { branch_id: 'b2', branch_name: 'Makati', total: '40.00' };

  const summary = (branches: SummaryBranch[]): PaymentSummary => ({
    currency: 'PHP',
    from: '2026-10',
    to: '2026-11',
    branches,
    months: [
      {
        month: '2026-10',
        total: '111.00',
        by_branch: branches.map((branch) => ({ branch_id: branch.branch_id, amount: '1.00' })),
      },
      {
        month: '2026-11',
        total: '0.00',
        by_branch: branches.map((branch) => ({ branch_id: branch.branch_id, amount: '0.00' })),
      },
    ],
    total: '999.99',
  });

  const texts = (cells: { text: string }[]) => cells.map((cell) => cell.text);

  it('gives each branch a column, then Total, with every total as the server sent it', () => {
    const view = collectedTable(summary([MAIN, MAKATI]), '2026-11', 'en-PH');

    expect(view.columns.map((column) => column.label)).toEqual(['Main Campus', 'Makati', 'Total']);
    expect(texts(view.rows[0].cells)).toEqual(['₱1.00', '₱1.00', '₱111.00']);
    expect(texts(view.footer)).toEqual(['₱300.00', '₱40.00', '₱999.99']);
  });

  it('lets one branch stand alone, since its column is already the total', () => {
    const view = collectedTable(summary([MAKATI]), '2026-11', 'en-PH');

    expect(view.columns.map((column) => column.label)).toEqual(['Makati']);
    expect(texts(view.rows[0].cells)).toEqual(['₱1.00']);
    expect(texts(view.footer)).toEqual(['₱40.00']);
  });

  it('shows Total alone when a branch filter matched nothing', () => {
    const view = collectedTable(summary([]), '2026-11', 'en-PH');

    expect(view.columns.map((column) => column.label)).toEqual(['Total']);
    expect(texts(view.rows[1].cells)).toEqual(['₱0.00']);
    expect(texts(view.footer)).toEqual(['₱999.99']);
  });

  it('names months in full and marks this one as to date', () => {
    const view = collectedTable(summary([MAIN]), '2026-11', 'en-PH');

    expect(view.rows.map((row) => row.label)).toEqual(['October 2026', 'November 2026 (to date)']);
    expect(view.rows[1].cells[0].zero).toBe(true);
  });

  it('shows a cell the server left out as missing, never as zero', () => {
    const gappy = summary([MAIN, MAKATI]);
    gappy.months[0].by_branch = [{ branch_id: 'b1', amount: '1.00' }];

    expect(texts(collectedTable(gappy, '2026-11', 'en-PH').rows[0].cells)).toEqual([
      '₱1.00',
      '—',
      '₱111.00',
    ]);
  });

  it('renders a real table: caption, scoped headers, and the footer', () => {
    const fixture = TestBed.createComponent(CollectedTableComponent);
    fixture.componentRef.setInput('summary', summary([MAIN, MAKATI]));
    fixture.componentRef.setInput('current', '2026-11');
    fixture.componentRef.setInput('caption', 'Gross collected per month, Oct 2026 to Nov 6, 2026, All branches');
    fixture.detectChanges();
    const table = fixture.nativeElement.querySelector('table') as HTMLTableElement;

    expect(table.caption?.textContent?.trim()).toBe(
      'Gross collected per month, Oct 2026 to Nov 6, 2026, All branches',
    );
    expect(table.querySelectorAll('thead th[scope="col"]').length).toBe(4);
    expect(table.querySelectorAll('tbody th[scope="row"]').length).toBe(2);
    expect(table.tFoot?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Total ₱300.00 ₱40.00 ₱999.99',
    );
  });
});
