import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Preset, RunMode, StartRunRequest } from '../../../../shared/contract';
import { SpecForm } from './spec-form';

const presets: Preset[] = [
  {
    id: 'slugify',
    title: 'slugify',
    spec: {
      functionName: 'slugify',
      signature: 'slugify(input: string): string',
      description: 'Slugs.',
      criteria: ['lowercases', 'trims hyphens'],
    },
  },
  {
    id: 'parse-duration',
    title: 'parseDuration',
    spec: {
      functionName: 'parseDuration',
      signature: 'parseDuration(text: string): number',
      description: 'Durations.',
      criteria: ['parses 1h'],
    },
  },
];

async function setup(mode: RunMode) {
  const fixture: ComponentFixture<SpecForm> = TestBed.createComponent(SpecForm);
  fixture.componentRef.setInput('presets', presets);
  fixture.componentRef.setInput('mode', mode);
  const emitted: StartRunRequest[] = [];
  fixture.componentInstance.start.subscribe((request) => emitted.push(request));
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const q = <T extends Element>(id: string) => el.querySelector<T>(`[data-testid="${id}"]`)!;
  return { fixture, el, q, emitted };
}

describe('SpecForm', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [SpecForm] }));

  it('loads the first preset into the form', async () => {
    const { el, q } = await setup('scripted');
    expect(q<HTMLInputElement>('functionName').value).toBe('slugify');
    expect(el.querySelectorAll('ol input')).toHaveLength(2);
  });

  it('switches presets', async () => {
    const { fixture, el, q } = await setup('scripted');
    fixture.componentInstance.applyPreset('parse-duration');
    await fixture.whenStable();
    expect(q<HTMLInputElement>('signature').value).toBe('parseDuration(text: string): number');
    expect(el.querySelectorAll('ol input')).toHaveLength(1);
  });

  it('sends only the preset id in offline mode and keeps fields read-only', async () => {
    const { q, emitted } = await setup('scripted');
    expect(q<HTMLInputElement>('functionName').disabled).toBe(true);
    q<HTMLButtonElement>('submit').click();
    expect(emitted).toEqual([{ presetId: 'slugify' }]);
  });

  it('sends an edited spec in live mode', async () => {
    const { fixture, q, emitted } = await setup('claude');
    const name = q<HTMLInputElement>('functionName');
    expect(name.disabled).toBe(false);
    name.value = 'toSlug';
    name.dispatchEvent(new Event('input'));
    const signature = q<HTMLInputElement>('signature');
    signature.value = 'toSlug(input: string): string';
    signature.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    q<HTMLButtonElement>('submit').click();
    expect(emitted[0]?.spec?.functionName).toBe('toSlug');
    expect(emitted[0]?.spec?.criteria).toEqual(['lowercases', 'trims hyphens']);
  });

  it('blocks submit in live mode without acceptance criteria', async () => {
    const { fixture, el, q, emitted } = await setup('claude');
    // Remove criteria one at a time; the list re-renders after each removal.
    while (el.querySelector('li button')) {
      el.querySelector<HTMLButtonElement>('li button')!.click();
      await fixture.whenStable();
    }
    expect(q<HTMLButtonElement>('submit').disabled).toBe(true);
    q<HTMLButtonElement>('submit').click();
    expect(emitted).toEqual([]);
  });
});
