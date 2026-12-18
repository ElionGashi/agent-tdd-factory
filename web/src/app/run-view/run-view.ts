import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { RunState } from '../run-state';

@Component({
  selector: 'app-run-view',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './run-view.html',
  styleUrl: './run-view.css',
})
export class RunView {
  readonly run = input.required<RunState>();

  protected readonly lastRun = computed(() => this.run().testRuns.at(-1) ?? null);

  protected readonly statusLabel = computed(() => {
    switch (this.run().status) {
      case 'idle':
        return 'Waiting for a run';
      case 'running':
        return 'Running';
      case 'passed':
        return 'Green: all tests pass';
      case 'failed':
        return 'Failed';
      case 'error':
        return 'Error';
    }
  });

  protected passRatio(passed: number, failed: number): number {
    const total = passed + failed;
    return total === 0 ? 0 : (passed / total) * 100;
  }
}
