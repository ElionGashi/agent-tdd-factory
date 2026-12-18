import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  HealthResponse,
  Preset,
  RunEvent,
  StartRunRequest,
  StartRunResponse,
} from '../../../shared/contract';
import { initialRunState, reduceRun, type RunState } from './run-state';

@Injectable({ providedIn: 'root' })
export class RunService {
  private readonly http = inject(HttpClient);
  private source: EventSource | null = null;

  readonly health = signal<HealthResponse | null>(null);
  readonly presets = signal<Preset[]>([]);
  readonly error = signal<string | null>(null);
  readonly run = signal<RunState>(initialRunState);
  readonly running = computed(() => this.run().status === 'running');

  async load(): Promise<void> {
    try {
      const [health, presets] = await Promise.all([
        firstValueFrom(this.http.get<HealthResponse>('/api/health')),
        firstValueFrom(this.http.get<Preset[]>('/api/presets')),
      ]);
      this.health.set(health);
      this.presets.set(presets);
    } catch {
      this.error.set('Cannot reach the agent server. Is it running on port 3000?');
    }
  }

  async start(request: StartRunRequest): Promise<void> {
    this.error.set(null);
    try {
      const { runId } = await firstValueFrom(this.http.post<StartRunResponse>('/api/runs', request));
      this.follow(runId);
    } catch (err) {
      const message = err instanceof HttpErrorResponse ? err.error?.error : null;
      this.error.set(message ?? 'Could not start the run.');
    }
  }

  /** Streams a run's events (Server-Sent Events) into the run signal. */
  private follow(runId: string): void {
    this.source?.close();
    this.run.set(initialRunState);

    const source = new EventSource(`/api/runs/${runId}/events`);
    this.source = source;
    source.onmessage = (message: MessageEvent<string>) => {
      const event = JSON.parse(message.data) as RunEvent;
      this.run.update((state) => reduceRun(state, event));
      if (event.type === 'finished') source.close();
    };
    source.onerror = () => {
      source.close();
      if (this.running()) this.error.set('Lost the connection to the run.');
    };
  }
}
