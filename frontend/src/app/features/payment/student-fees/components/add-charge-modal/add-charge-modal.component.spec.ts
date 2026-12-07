import { WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError, PageMeta } from '../../../../../core/http/api.types';
import { NOW } from '../../../../../core/time/school-day';
import { EnrollmentWithBranch } from '../../../../student/student.types';
import { Charge, ChargeInput, PriceItem } from '../../../fee.types';
import { FeeService } from '../../../services/fee.service';
import { AddChargeModalComponent } from './add-charge-modal.component';

/**
 * Charging from the price list: what picking an item fills in, what the body
 * carries for a fee and for a package, and what the form refuses.
 */
describe('AddChargeModalComponent', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let items: () => Observable<{ items: PriceItem[]; meta: PageMeta }>;
  let isAdmin: WritableSignal<boolean>;
  let fixture: ComponentFixture<AddChargeModalComponent>;
  let modal: AddChargeModalComponent;
  let charged: Charge[];

  /** 7:30 a.m. on Nov 4 in Manila, still Nov 3 in UTC. */
  const INSTANT = new Date('2026-11-03T23:30:00Z');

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

  const item = (overrides: Partial<PriceItem> = {}): PriceItem => ({
    id: 'piano8',
    organization_id: 'org1',
    kind: 'package',
    name: '8-lesson piano package',
    price: '4500.00',
    currency: 'PHP',
    lessons: 8,
    valid_for: 2,
    valid_unit: 'months',
    charge_count: 3,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  const reg = item({ id: 'reg', kind: 'fee', name: 'Registration fee', price: '1500.00', lessons: null, valid_for: null, valid_unit: null });

  function open(enrollments = [enrollment('e1', 'Main Campus')]) {
    fixture.componentRef.setInput('studentId', 's1');
    fixture.componentRef.setInput('studentName', 'Ana Reyes');
    fixture.componentRef.setInput('enrollments', enrollments);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  const pick = (id: string) => modal.form.controls.itemId.setValue(id);
  const sent = (): ChargeInput => fees.charge.calls.mostRecent().args[1];

  beforeEach(() => {
    isAdmin = signal(true);
    items = () => of({ items: [item(), reg], meta: { page: 1, limit: 100, total: 2 } });
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['listItems', 'charge']);
    fees.listItems.and.callFake(() => items());
    fees.charge.and.callFake((_id: string, input: ChargeInput) => of({ id: 'c9', ...input } as unknown as Charge));

    TestBed.configureTestingModule({
      imports: [AddChargeModalComponent],
      providers: [
        provideRouter([]),
        { provide: FeeService, useValue: fees },
        {
          provide: SessionStore,
          useValue: { isAdmin, organization: signal({ timezone: 'Asia/Manila', currency: 'PHP', locale: 'en-PH' }) },
        },
        { provide: NOW, useValue: () => INSTANT },
      ],
    });

    fixture = TestBed.createComponent(AddChargeModalComponent);
    modal = fixture.componentInstance;
    charged = [];
    modal.charged.subscribe((value) => charged.push(value));
  });

  it('asks for the price list when it opens, and offers packages and fees apart', () => {
    open();

    expect(fees.listItems).toHaveBeenCalledOnceWith({ page: 1, limit: 100 });
    const groups = Array.from(fixture.nativeElement.querySelectorAll('optgroup') as NodeListOf<HTMLOptGroupElement>).map((g) => g.label);
    expect(groups).toEqual(['Lesson packages', 'Fees']);
  });

  it("fills in the item's price, lessons and an expiry from today at the school", () => {
    open();

    pick('piano8');

    expect(modal.form.controls.chargedOn.value).toBe('2026-11-04');
    expect(modal.form.controls.amount.value).toBe('4500.00');
    expect(modal.form.controls.lessons.value).toBe('8');
    expect(modal.form.controls.expires.value).toBe('2027-01-04');
  });

  it('moves an expiry nobody typed when the date changes, and leaves a typed one', () => {
    open();
    pick('piano8');

    modal.form.controls.chargedOn.setValue('2026-10-31');
    expect(modal.form.controls.expires.value).toBe('2026-12-31');

    modal.form.controls.expires.setValue('2027-03-01');
    modal.touchExpires();
    modal.form.controls.chargedOn.setValue('2026-11-01');
    expect(modal.form.controls.expires.value).toBe('2027-03-01');
  });

  it('says when the amount is not the list price', () => {
    open();
    pick('piano8');
    expect(modal.amountHelp).toBe('From the price list. A change here applies to this charge only.');

    modal.form.controls.amount.setValue('4000');

    expect(modal.amountHelp).toBe('Changed from the list price, ₱4,500.00, for this charge only.');
  });

  it("sends a package's lessons and expiry, null when cleared, and a fee's neither", () => {
    open();
    pick('piano8');
    modal.form.controls.expires.setValue('');
    modal.save();
    expect(sent()).toEqual({
      enrollment_id: 'e1',
      price_item_id: 'piano8',
      amount: '4500.00',
      charged_on: '2026-11-04',
      lessons: 8,
      expires_on: null,
    });

    open();
    pick('reg');
    modal.form.controls.note.setValue('  first term ');
    modal.save();
    expect(sent()).toEqual({
      enrollment_id: 'e1',
      price_item_id: 'reg',
      amount: '1500.00',
      charged_on: '2026-11-04',
      note: 'first term',
    });
  });

  it('asks which branch only when there is a choice, and refuses to send without one', () => {
    open([enrollment('e1', 'Main Campus'), enrollment('e2', 'Makati')]);
    pick('reg');

    modal.save();
    expect(fees.charge).not.toHaveBeenCalled();
    expect(modal.branchError).toBe('Choose the branch this charge is for.');

    modal.form.controls.enrollmentId.setValue('e2');
    modal.save();
    expect(sent().enrollment_id).toBe('e2');
  });

  it('refuses no item, a bad amount, lessons out of range, an early expiry and a future date', () => {
    open();
    modal.save();
    expect(modal.itemError).toBe('Choose what is being charged.');

    pick('piano8');
    modal.form.controls.amount.setValue('1,500');
    modal.form.controls.lessons.setValue('0');
    modal.form.controls.chargedOn.setValue('2026-11-05');
    // Typed after the date, so the date no longer moves it.
    modal.form.controls.expires.setValue('2026-11-04');
    modal.touchExpires();
    modal.save();

    expect(modal.amountMessage).toBe('Use digits and a decimal point only, with no commas.');
    expect(modal.lessonsError).toBe('A whole number from 1 to 100.');
    expect(modal.expiresError).toBe('The expiry has to be after the date charged.');
    expect(modal.dateError).toContain('cannot be after today');
    expect(fees.charge).not.toHaveBeenCalled();
  });

  it('sends one request however often Add charge is pressed', () => {
    fees.charge.and.returnValue(new Subject<Charge>());
    open();
    pick('reg');

    modal.save();
    modal.save();

    expect(fees.charge).toHaveBeenCalledTimes(1);
  });

  it('says what to do with an empty price list, by role', () => {
    items = () => of({ items: [], meta: { page: 1, limit: 100, total: 0 } });
    open();
    expect(fixture.nativeElement.textContent).toContain('Add what the school sells');

    isAdmin.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ask an admin to add what the school sells.');
  });

  it('says what to do when the item was archived meanwhile', () => {
    fees.charge.and.returnValue(throwError(() => new ApiError('Archived', 'CONFLICT', 409)));
    open();
    pick('reg');

    modal.save();

    expect(modal.errorMessage).toContain('taken off the price list');
  });
});
