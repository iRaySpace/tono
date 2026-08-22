import { CommonModule } from '@angular/common';
import { Component, Input, Output, EventEmitter, OnInit, forwardRef } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export interface Option {
  value: string;
  text: string;
}

/**
 * A multiple-choice picker that works two ways.
 *
 * It began as a demo component driven by `[defaultSelected]` and
 * `(selectionChange)`, which `/form-elements` still uses. That path seeded the
 * selection in `ngOnInit` **and nowhere else**, so a modal reopened for a
 * different record kept the previous record's selection — a stale answer
 * written silently rather than a visible break.
 *
 * It is now also a `ControlValueAccessor`, so a reactive form can bind it with
 * `formControlName` and reseed it at any time. Both paths are kept, and both
 * are tested: removing the input/output pair would break the demo screen.
 */
@Component({
  selector: 'app-multi-select',
  imports: [
    CommonModule,
  ],
  templateUrl: './multi-select.component.html',
  styles: ``,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => MultiSelectComponent),
      multi: true,
    },
  ],
})
export class MultiSelectComponent implements OnInit, ControlValueAccessor {

  @Input() label: string = '';
  @Input() options: Option[] = [];
  @Input() defaultSelected: string[] = [];
  @Input() disabled: boolean = false;
  @Output() selectionChange = new EventEmitter<string[]>();

  selectedOptions: string[] = [];
  isOpen = false;

  /** Set by `setDisabledState`, kept apart from the `disabled` input so a form
   *  and a template binding cannot fight over one field. */
  private disabledByForm = false;

  /**
   * Whether a form has written a value. `FormControlDirective.ngOnChanges`
   * calls `writeValue` before this component's `ngOnInit` runs, so without this
   * the `defaultSelected` seeding below would overwrite the control's value
   * with an empty array on every first render.
   */
  private writtenByForm = false;

  private onChange: (value: string[]) => void = () => {};
  private onTouched: () => void = () => {};

  ngOnInit() {
    if (!this.writtenByForm) {
      this.selectedOptions = [...this.defaultSelected];
    }
  }

  /* ControlValueAccessor ------------------------------------------------- */

  writeValue(value: string[] | null): void {
    // `reset()` writes null; rendering that as chips would be a crash.
    this.selectedOptions = value ? [...value] : [];
    this.writtenByForm = true;
  }

  registerOnChange(fn: (value: string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabledByForm = isDisabled;
  }

  get isDisabled(): boolean {
    return this.disabled || this.disabledByForm;
  }

  /* Interaction ---------------------------------------------------------- */

  toggleDropdown() {
    if (this.isDisabled) return;

    this.isOpen = !this.isOpen;

    // Closing is the moment this control has been "left", which is what
    // `touched`-gated validation messages wait for.
    if (!this.isOpen) this.onTouched();
  }

  handleSelect(optionValue: string) {
    if (this.selectedOptions.includes(optionValue)) {
      this.selectedOptions = this.selectedOptions.filter(v => v !== optionValue);
    } else {
      this.selectedOptions = [...this.selectedOptions, optionValue];
    }
    this.emit();
  }

  removeOption(value: string) {
    if (this.isDisabled) return;

    this.selectedOptions = this.selectedOptions.filter(opt => opt !== value);
    this.emit();
  }

  get selectedValuesText(): string[] {
    return this.selectedOptions
      .map(value => this.options.find(option => option.value === value)?.text || '')
      .filter(Boolean);
  }

  /** Both consumers hear about a change: the demo's output and the form. */
  private emit() {
    this.selectionChange.emit(this.selectedOptions);
    this.onChange(this.selectedOptions);
  }
}
