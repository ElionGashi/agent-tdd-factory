import { randomUUID } from 'node:crypto';
import type { RunEvent, RunEventInput, RunMode, Spec } from '../../shared/contract.ts';
import { runAgent, type LoopOptions } from './agent/loop.ts';
import type { ModelProvider } from './agent/provider.ts';

// In-memory run store. Every event is kept, so a browser that connects late
// (or reconnects) gets the full history replayed before the live events.

type Listener = (event: RunEvent) => void;

interface Run {
  id: string;
  events: RunEvent[];
  listeners: Set<Listener>;
  done: boolean;
}

export const MAX_ACTIVE_RUNS = 3;
const MAX_STORED_RUNS = 50;

export class RunStore {
  private readonly runs = new Map<string, Run>();

  activeCount(): number {
    return [...this.runs.values()].filter((run) => !run.done).length;
  }

  start(spec: Spec, provider: ModelProvider, options?: LoopOptions): string {
    const id = randomUUID();
    const run: Run = { id, events: [], listeners: new Set(), done: false };
    this.runs.set(id, run);
    this.prune();

    const emit = (input: RunEventInput) => {
      const event = { ...input, at: Date.now() } as RunEvent;
      run.events.push(event);
      if (event.type === 'finished') run.done = true;
      for (const listener of run.listeners) listener(event);
    };

    const mode: RunMode = provider.mode;
    emit({ type: 'run_started', runId: id, mode, spec });
    runAgent(spec, provider, emit, options).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: 'finished', status: 'error', reason: `Unexpected error: ${message}`, turns: 0, testRuns: 0 });
    });
    return id;
  }

  /** Replays past events, then streams new ones. Returns an unsubscribe function. */
  subscribe(id: string, listener: Listener): (() => void) | null {
    const run = this.runs.get(id);
    if (!run) return null;
    for (const event of run.events) listener(event);
    if (run.done) return () => {};
    run.listeners.add(listener);
    return () => run.listeners.delete(listener);
  }

  private prune(): void {
    for (const [id, run] of this.runs) {
      if (this.runs.size <= MAX_STORED_RUNS) break;
      if (run.done) this.runs.delete(id);
    }
  }
}
