import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { Charge } from '../../../fee.types';
import { FeeService } from '../../../services/fee.service';
import { VoidChargeModalComponent } from './void-charge-modal.component';

/** Voiding a charge: a reason, one request, and a 409 that catches the list up. */
describe('VoidChargeModalComponent', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let fixture: ComponentFixture<VoidChargeModalComponent>;
  let modal: VoidChargeModalComponent;
  let staleCount: number;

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
    lessons_used: 3,
    lessons_left: 5,
    expired: false,
    ...overrides,
  });

  function open(target = charge()) {
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('charge', target);
    fixture.componentRef.setInput('branchName', 'Main Campus');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  beforeEach(() => {
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['voidCharge']);
    fees.voidCharge.and.callFake((_s: string, _c: string, input: { reason: string }) =>
      of(charge({ voided_at: '2026-11-04T01:00:00Z', void_reason: input.reason })),
    );

    TestBed.configureTestingModule({
      imports: [VoidChargeModalComponent],
      providers: [
        { provide: FeeService, useValue: fees },
        { provide: SessionStore, useValue: { organization: signal({ locale: 'en-PH' }) } },
      ],
    });

    fixture = TestBed.createComponent(VoidChargeModalComponent);
    modal = fixture.componentInstance;
    staleCount = 0;
    modal.stale.subscribe(() => (staleCount += 1));
  });

  it('names the charge, says it stays, and what becomes of lessons taken', () => {
    open();
    const text: string = fixture.nativeElement.textContent;

    expect(modal.detail).toBe('8-lesson piano package · Main Campus · Tue, Nov 3, 2026');
    expect(text).toContain('marked void');
    expect(text).toContain('cannot be undone');
    expect(text).toContain('3 lessons were already taken from this package. Those marks stay in the attendance.');
  });

  it('refuses without a reason, and sends it trimmed', () => {
    open();
    modal.confirm();
    expect(fees.voidCharge).not.toHaveBeenCalled();
    expect(modal.reasonError).toBe('Say why this charge is being voided.');

    modal.reason.setValue('  Charged twice ');
    modal.confirm();
    expect(fees.voidCharge).toHaveBeenCalledWith('s1', 'c1', { reason: 'Charged twice' });
  });

  it('sends one request however often it is pressed', () => {
    fees.voidCharge.and.returnValue(new Subject<Charge>());
    open();
    modal.reason.setValue('Charged twice');

    modal.confirm();
    modal.confirm();

    expect(fees.voidCharge).toHaveBeenCalledTimes(1);
  });

  it('on a 409 says someone got there first and asks for a reload', () => {
    fees.voidCharge.and.returnValue(throwError(() => new ApiError('Already void', 'CONFLICT', 409)));
    open();
    modal.reason.setValue('Charged twice');

    modal.confirm();

    expect(modal.settled).toBe(true);
    expect(modal.errorMessage).toContain('already voided');
    expect(staleCount).toBe(1);
  });
});
