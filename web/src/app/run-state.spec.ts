import type { RunEvent, Spec } from '../../../shared/contract';
import { initialRunState, reduceRun, type RunState } from './run-state';

const spec: Spec = {
  functionName: 'slugify',
  signature: 'slugify(input: string): string',
  description: 'Slugs.',
  criteria: ['a', 'b'],
};

function play(events: RunEvent[]): RunState {
  return events.reduce(reduceRun, initialRunState);
}

describe('reduceRun', () => {
  it('starts a fresh run and clears any previous one', () => {
    const previous: RunState = { ...initialRunState, status: 'failed', turns: 9 };
    const state = reduceRun(previous, { type: 'run_started', runId: 'r1', mode: 'scripted', spec, at: 1 });
    expect(state.status).toBe('running');
    expect(state.runId).toBe('r1');
    expect(state.turns).toBe(0);
    expect(state.timeline).toHaveLength(1);
  });

  it('keeps the latest version of each artifact', () => {
    const state = play([
      { type: 'run_started', runId: 'r1', mode: 'claude', spec, at: 1 },
      { type: 'artifact', kind: 'implementation', version: 1, code: 'v1', at: 2 },
      { type: 'artifact', kind: 'implementation', version: 2, code: 'v2', at: 3 },
      { type: 'artifact', kind: 'tests', version: 1, code: 't1', at: 4 },
    ]);
    expect(state.implementation).toEqual({ version: 2, code: 'v2' });
    expect(state.tests).toEqual({ version: 1, code: 't1' });
  });

  it('records test runs and marks red and green in the timeline', () => {
    const state = play([
      { type: 'run_started', runId: 'r1', mode: 'claude', spec, at: 1 },
      { type: 'test_run', attempt: 1, passed: 2, failed: 3, durationMs: 10, output: 'x', at: 2 },
      { type: 'test_run', attempt: 2, passed: 5, failed: 0, durationMs: 9, output: '', at: 3 },
    ]);
    expect(state.testRuns.map((r) => r.failed)).toEqual([3, 0]);
    expect(state.timeline.slice(-2).map((t) => t.tone)).toEqual(['bad', 'good']);
  });

  it('sums token usage and counts model turns', () => {
    const state = play([
      { type: 'run_started', runId: 'r1', mode: 'claude', spec, at: 1 },
      { type: 'usage', inputTokens: 100, outputTokens: 20, at: 2 },
      { type: 'usage', inputTokens: 150, outputTokens: 30, at: 3 },
    ]);
    expect(state.tokens).toEqual({ input: 250, output: 50 });
    expect(state.turns).toBe(2);
  });

  it('shows gate rejections and refused tool calls, but not passing gates', () => {
    const state = play([
      { type: 'run_started', runId: 'r1', mode: 'claude', spec, at: 1 },
      { type: 'gate', target: 'tests', ok: true, problems: [], at: 2 },
      { type: 'gate', target: 'implementation', ok: false, problems: ['import "node:fs" is not allowed'], at: 3 },
      { type: 'tool_rejected', tool: 'write_tests', reason: 'Tests are frozen', at: 4 },
    ]);
    expect(state.timeline.map((t) => t.label)).toEqual(['Started', 'Gate', 'Refused']);
    expect(state.timeline[1]?.text).toContain('node:fs');
  });

  it('ends with the final status and reason', () => {
    const state = play([
      { type: 'run_started', runId: 'r1', mode: 'claude', spec, at: 1 },
      { type: 'finished', status: 'passed', reason: 'All green', turns: 6, testRuns: 2, at: 2 },
    ]);
    expect(state.status).toBe('passed');
    expect(state.reason).toBe('All green');
  });
});
