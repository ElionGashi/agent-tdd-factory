import { Component, inject } from '@angular/core';
import type { StartRunRequest } from '../../../shared/contract';
import { RunService } from './run.service';
import { RunView } from './run-view/run-view';
import { SpecForm } from './spec-form/spec-form';

@Component({
  selector: 'app-root',
  imports: [SpecForm, RunView],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly runs = inject(RunService);

  constructor() {
    void this.runs.load();
  }

  protected onStart(request: StartRunRequest): void {
    void this.runs.start(request);
  }
}
