import { TestBed } from '@angular/core/testing';
import { initialRunState, type RunState } from '../run-state';
import { RunView } from './run-view';

describe('RunView', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RunView] }));

  async function render(run: RunState) {
    const fixture = TestBed.createComponent(RunView);
    fixture.componentRef.setInput('run', run);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows an idle state before any run', async () => {
    const el = await render(initialRunState);
    expect(el.querySelector('[data-testid="status"]')?.textContent).toContain('Waiting');
    expect(el.querySelector('[data-testid="timeline"]')).toBeNull();
  });

  it('shows a finished green run with its test runs and code', async () => {
    const el = await render({
      ...initialRunState,
      status: 'passed',
      mode: 'scripted',
      tests: { version: 1, code: 'test code' },
      implementation: { version: 2, code: 'impl code' },
      testRuns: [
        { attempt: 1, passed: 2, failed: 3, durationMs: 120, output: 'not ok' },
        { attempt: 2, passed: 5, failed: 0, durationMs: 110, output: '' },
      ],
      timeline: [{ at: 0, label: 'Finished', text: 'done', tone: 'good' }],
    });
    expect(el.querySelector('[data-testid="status"]')?.textContent).toContain('Green');
    expect(el.querySelector('[data-testid="test-runs"]')?.textContent).toBe('2');
    expect(el.textContent).toContain('impl code');
    expect(el.textContent).toContain('v2');
  });
});
