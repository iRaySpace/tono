import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Component } from '@angular/core';
import { MultiSelectComponent, Option } from './multi-select.component';

const options: Option[] = [
  { value: 'b1', text: 'Main Campus' },
  { value: 'b2', text: 'North Annex' },
];

/**
 * This component seeded `selectedOptions` from `defaultSelected` in `ngOnInit`
 * and nowhere else, so a modal reopened for a different person showed the
 * previous person's selection — a stale answer silently written to someone's
 * branch assignments rather than a visible break.
 *
 * Making it a `ControlValueAccessor` fixes it at the source. The demo screen
 * `/form-elements` drives the same component through `defaultSelected` and
 * `selectionChange`, so both paths are tested here: the fix is not allowed to
 * take that one away.
 */
@Component({
  imports: [ReactiveFormsModule, MultiSelectComponent],
  template: `<app-multi-select [options]="options" [formControl]="control" />`,
})
class HostComponent {
  readonly options = options;
  readonly control = new FormControl<string[]>([], { nonNullable: true });
}

describe('MultiSelectComponent as a form control', () => {

  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let select: MultiSelectComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
    select = fixture.debugElement.children[0].componentInstance;
  });

  it('shows what the control already holds', () => {
    host.control.setValue(['b2']);
    fixture.detectChanges();

    expect(select.selectedOptions).toEqual(['b2']);
  });

  it('marks the options already selected in the open list', () => {
    // The template shipped with `bg-primary/10` on this row and `primary` is
    // not a colour in the theme, so an already-chosen branch looked exactly
    // like an unchosen one. The tick is what the assertion holds onto: colour
    // alone is not an indicator.
    host.control.setValue(['b2']);
    select.toggleDropdown();
    fixture.detectChanges();

    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '.max-h-60 > div > div',
    );

    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('[data-selected-tick]')).toBeNull();
    expect(rows[1].querySelector('[data-selected-tick]')).not.toBeNull();
  });

  it('marks an option the moment it is picked, and unmarks it when picked again', () => {
    select.toggleDropdown();
    fixture.detectChanges();

    select.handleSelect('b1');
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[data-selected-tick]').length,
    ).toBe(1);

    select.handleSelect('b1');
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[data-selected-tick]').length,
    ).toBe(0);
  });

  it('replaces the selection when the control is written again', () => {
    // The whole bug: this used to work only before the first render.
    host.control.setValue(['b1']);
    fixture.detectChanges();
    host.control.setValue(['b2']);
    fixture.detectChanges();

    expect(select.selectedOptions).toEqual(['b2']);
  });

  it('writes a selection back to the control', () => {
    select.handleSelect('b1');

    expect(host.control.value).toEqual(['b1']);
  });

  it('writes a removal back to the control', () => {
    host.control.setValue(['b1', 'b2']);
    fixture.detectChanges();

    select.removeOption('b1');

    expect(host.control.value).toEqual(['b2']);
  });

  it('treats a null written by the control as an empty selection', () => {
    // `reset()` writes null; rendering "null" chips would be a crash.
    host.control.reset();
    fixture.detectChanges();

    expect(select.selectedOptions).toEqual([]);
  });

  it('cannot be opened while the control is disabled', () => {
    host.control.disable();
    fixture.detectChanges();

    select.toggleDropdown();

    expect(select.isOpen).toBe(false);
  });

  it('marks the control touched when the dropdown closes', () => {
    expect(host.control.touched).toBe(false);

    select.toggleDropdown();
    select.toggleDropdown();

    expect(host.control.touched).toBe(true);
  });
});

describe('MultiSelectComponent as a plain input/output component', () => {

  let fixture: ComponentFixture<MultiSelectComponent>;
  let component: MultiSelectComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MultiSelectComponent] }).compileComponents();
    fixture = TestBed.createComponent(MultiSelectComponent);
    component = fixture.componentInstance;
  });

  it('still seeds from defaultSelected, which /form-elements depends on', () => {
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('defaultSelected', ['b2']);
    fixture.detectChanges();

    expect(component.selectedOptions).toEqual(['b2']);
    expect(component.selectedValuesText).toEqual(['North Annex']);
  });

  it('still emits selectionChange, which /form-elements depends on', () => {
    fixture.componentRef.setInput('options', options);
    fixture.detectChanges();

    let emitted: string[] | undefined;
    component.selectionChange.subscribe((value) => (emitted = value));
    component.handleSelect('b1');

    expect(emitted).toEqual(['b1']);
  });

  it('still refuses to open when the disabled input is set', () => {
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    component.toggleDropdown();

    expect(component.isOpen).toBe(false);
  });
});
