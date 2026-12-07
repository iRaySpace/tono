import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '../../../../../core/auth/session.store';
import { ApiError } from '../../../../../core/http/api.types';
import { PriceItem, PriceItemInput } from '../../../fee.types';
import { FeeService } from '../../../services/fee.service';
import { PriceItemModalComponent } from './price-item-modal.component';

/** Adding and changing a price-list item: what the body carries, and what the form refuses. */
describe('PriceItemModalComponent', () => {

  let fees: jasmine.SpyObj<FeeService>;
  let fixture: ComponentFixture<PriceItemModalComponent>;
  let modal: PriceItemModalComponent;
  let saved: PriceItem[];

  const item = (overrides: Partial<PriceItem> = {}): PriceItem => ({
    id: 'i1',
    organization_id: 'org1',
    kind: 'package',
    name: '8-lesson piano package',
    price: '4500.00',
    currency: 'PHP',
    lessons: 8,
    valid_for: 2,
    valid_unit: 'months',
    charge_count: 41,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  function open(editing: PriceItem | null = null) {
    fixture.componentRef.setInput('item', editing);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
  }

  function fill(name: string, price: string) {
    modal.form.controls.name.setValue(name);
    modal.form.controls.price.setValue(price);
  }

  const sent = (): PriceItemInput =>
    (fees.createItem.calls.mostRecent() ?? fees.updateItem.calls.mostRecent()).args.at(-1) as PriceItemInput;

  beforeEach(() => {
    fees = jasmine.createSpyObj<FeeService>('FeeService', ['createItem', 'updateItem']);
    fees.createItem.and.callFake((input: PriceItemInput) => of(item({ ...input, id: 'new', charge_count: 0 } as Partial<PriceItem>)));
    fees.updateItem.and.callFake((_id: string, input: PriceItemInput) => of(item(input as Partial<PriceItem>)));

    TestBed.configureTestingModule({
      imports: [PriceItemModalComponent],
      providers: [
        { provide: FeeService, useValue: fees },
        { provide: SessionStore, useValue: { organization: signal({ currency: 'PHP', locale: 'en-PH' }) } },
      ],
    });

    fixture = TestBed.createComponent(PriceItemModalComponent);
    modal = fixture.componentInstance;
    saved = [];
    modal.saved.subscribe((value) => saved.push(value));
  });

  it('adds a package with its lessons and validity', () => {
    open();
    fill('8-lesson voice package', '4800');
    modal.form.controls.lessons.setValue('8');
    modal.form.controls.validFor.setValue('2');

    modal.save();

    expect(sent()).toEqual({
      kind: 'package',
      name: '8-lesson voice package',
      price: '4800',
      lessons: 8,
      valid_for: 2,
      valid_unit: 'months',
    });
    expect(saved.length).toBe(1);
  });

  it('sends no validity for a package that never expires, and nothing but the basics for a fee', () => {
    open();
    fill('Trial lesson', '500');
    modal.form.controls.lessons.setValue('1');
    modal.save();
    expect(Object.keys(sent()).sort()).toEqual(['kind', 'lessons', 'name', 'price']);

    open();
    modal.pick('fee');
    fill('Registration fee', '1500');
    modal.form.controls.validFor.setValue('3');
    modal.save();
    expect(sent()).toEqual({ kind: 'fee', name: 'Registration fee', price: '1500' });
  });

  it('refuses a blank name, a bad price and lessons or validity out of range, before the wire', () => {
    open();
    modal.save();
    expect(modal.nameError).toBe('Give the item a name.');
    expect(modal.priceMessage).toBe('Amount is required.');

    fill('Package', '1,500');
    modal.form.controls.lessons.setValue('0');
    modal.form.controls.validFor.setValue('100');
    modal.save();

    expect(modal.priceMessage).toBe('Use digits and a decimal point only, with no commas.');
    expect(modal.lessonsError).toBe('A whole number from 1 to 100.');
    expect(modal.validError).toBe('A whole number from 1 to 99, or leave it empty.');
    expect(fees.createItem).not.toHaveBeenCalled();
  });

  it('says a change reaches only new charges, and locks the kind, for a charged item', () => {
    open(item());

    expect(fixture.nativeElement.textContent).toContain('The 41 charges already made keep the price and lessons they had.');
    modal.pick('fee');
    expect(modal.kind).toBe('package');

    modal.form.controls.price.setValue('5000');
    modal.save();
    expect(fees.updateItem).toHaveBeenCalledWith('i1', jasmine.objectContaining({ price: '5000', kind: 'package' }));
  });

  it('puts a name another item has on the Name field', () => {
    fees.createItem.and.returnValue(throwError(() => new ApiError('Name taken', 'CONFLICT', 409)));
    open();
    fill('Registration fee', '1500');
    modal.pick('fee');

    modal.save();

    expect(modal.nameError).toBe('Another item on the price list already has this name.');
  });

  it('sends one request however often Save is pressed', () => {
    fees.createItem.and.returnValue(new Subject<PriceItem>());
    open();
    fill('Recital fee', '1500');
    modal.pick('fee');

    modal.save();
    modal.save();

    expect(fees.createItem).toHaveBeenCalledTimes(1);
  });
});
