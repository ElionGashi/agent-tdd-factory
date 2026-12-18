import type { RunEvent, RunMode, RunStatus, Spec } from '../../../shared/contract';

// Pure reducer: folds the server's event stream into what the UI shows.
// Keeping it free of Angular makes it trivial to unit test.

export type Tone = 'neutral' | 'good' | 'bad';

export interface TimelineItem {
  at: number;
  label: string;
  text: string;
  tone: Tone;
}

export interface CodeArtifact {
  version: number;
  code: string;
}

export interface TestRunView {
  attempt: number;
  passed: number;
  failed: number;
  durationMs: number;
  output: string;
}

export interface RunState {
  runId: string | null;
  mode: RunMode | null;
  spec: Spec | null;
  status: RunStatus | 'idle';
  tests: CodeArtifact | null;
  implementation: CodeArtifact | null;
  testRuns: TestRunView[];
  timeline: TimelineItem[];
  tokens: { input: number; output: number };
  turns: number;
  reason: string | null;
}

export const initialRunState: RunState = {
  runId: null,
  mode: null,
  spec: null,
  status: 'idle',
  tests: null,
  implementation: null,
  testRuns: [],
  timeline: [],
  tokens: { input: 0, output: 0 },
  turns: 0,
  reason: null,
};

const TOOL_LABELS: Record<string, string> = {
  write_tests: 'Writing tests',
  write_implementation: 'Writing implementation',
  run_tests: 'Running tests',
  finish: 'Finishing',
};

export function reduceRun(state: RunState, event: RunEvent): RunState {
  const add = (label: string, text: string, tone: Tone = 'neutral'): TimelineItem[] => [
    ...state.timeline,
    { at: event.at, label, text, tone },
  ];

  switch (event.type) {
    case 'run_started':
      return {
        ...initialRunState,
        runId: event.runId,
        mode: event.mode,
        spec: event.spec,
        status: 'running',
        timeline: [{ at: event.at, label: 'Started', text: event.spec.signature, tone: 'neutral' }],
      };

    case 'agent_note':
      return { ...state, timeline: add('Agent', event.text) };

    case 'tool_call':
      return { ...state, timeline: add('Tool', TOOL_LABELS[event.tool] ?? event.tool) };

    case 'gate':
      return event.ok
        ? state
        : { ...state, timeline: add('Gate', `Rejected ${event.target}: ${event.problems.join('; ')}`, 'bad') };

    case 'tool_rejected':
      return { ...state, timeline: add('Refused', event.reason, 'bad') };

    case 'artifact': {
      const artifact = { version: event.version, code: event.code };
      return event.kind === 'tests' ? { ...state, tests: artifact } : { ...state, implementation: artifact };
    }

    case 'test_run': {
      const { attempt, passed, failed, durationMs, output } = event;
      const green = failed === 0;
      return {
        ...state,
        testRuns: [...state.testRuns, { attempt, passed, failed, durationMs, output }],
        timeline: add('Tests', `Run ${attempt}: ${passed} passed, ${failed} failed`, green ? 'good' : 'bad'),
      };
    }

    case 'usage':
      return {
        ...state,
        turns: state.turns + 1,
        tokens: {
          input: state.tokens.input + event.inputTokens,
          output: state.tokens.output + event.outputTokens,
        },
      };

    case 'finished':
      return {
        ...state,
        status: event.status,
        reason: event.reason,
        timeline: add('Finished', event.reason, event.status === 'passed' ? 'good' : 'bad'),
      };
  }
}
