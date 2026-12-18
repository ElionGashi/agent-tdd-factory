import { Component, computed, effect, input, output } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import type { Preset, RunMode, StartRunRequest } from '../../../../shared/contract';

function atLeastOneCriterion(control: AbstractControl): ValidationErrors | null {
  const values = (control as FormArray<FormControl<string>>).getRawValue();
  return values.some((v) => v.trim() !== '') ? null : { noCriteria: true };
}

@Component({
  selector: 'app-spec-form',
  imports: [ReactiveFormsModule],
  templateUrl: './spec-form.html',
  styleUrl: './spec-form.css',
})
export class SpecForm {
  readonly presets = input.required<Preset[]>();
  readonly mode = input<RunMode | null>(null);
  readonly busy = input(false);
  readonly start = output<StartRunRequest>();

  /** Offline mode can only replay the recorded presets. */
  protected readonly presetOnly = computed(() => this.mode() !== 'claude');

  protected readonly form = new FormGroup({
    presetId: new FormControl('', { nonNullable: true }),
    functionName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[A-Za-z_$][\w$]*$/)],
    }),
    signature: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    description: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    criteria: new FormArray<FormControl<string>>([], { validators: atLeastOneCriterion }),
  });

  protected get criteria(): FormArray<FormControl<string>> {
    return this.form.controls.criteria;
  }

  constructor() {
    // Load the first preset as soon as presets arrive.
    effect(() => {
      const first = this.presets()[0];
      if (first && !this.form.controls.presetId.value) this.applyPreset(first.id);
    });
    // Spec fields are read-only in offline mode.
    effect(() => {
      const fields = ['functionName', 'signature', 'description', 'criteria'] as const;
      for (const name of fields) {
        const control = this.form.controls[name];
        if (this.presetOnly()) control.disable({ emitEvent: false });
        else control.enable({ emitEvent: false });
      }
    });
  }

  protected onPresetChange(event: Event): void {
    this.applyPreset((event.target as HTMLSelectElement).value);
  }

  applyPreset(id: string): void {
    const preset = this.presets().find((p) => p.id === id);
    if (!preset) return;
    const { functionName, signature, description, criteria } = preset.spec;
    this.form.controls.presetId.setValue(id);
    this.form.patchValue({ functionName, signature, description });
    this.criteria.clear();
    for (const criterion of criteria) this.addCriterion(criterion);
    if (this.presetOnly()) this.criteria.disable({ emitEvent: false });
  }

  protected addCriterion(value = ''): void {
    this.criteria.push(new FormControl(value, { nonNullable: true }));
  }

  protected removeCriterion(index: number): void {
    this.criteria.removeAt(index);
  }

  protected canSubmit(): boolean {
    if (this.busy()) return false;
    return this.presetOnly() ? this.form.controls.presetId.value !== '' : this.form.valid;
  }

  protected submit(): void {
    if (!this.canSubmit()) return;
    if (this.presetOnly()) {
      this.start.emit({ presetId: this.form.controls.presetId.value });
      return;
    }
    const value = this.form.getRawValue();
    this.start.emit({
      spec: {
        functionName: value.functionName.trim(),
        signature: value.signature.trim(),
        description: value.description.trim(),
        criteria: value.criteria.map((c) => c.trim()).filter(Boolean),
      },
    });
  }
}
