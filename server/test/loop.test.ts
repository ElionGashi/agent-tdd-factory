import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RunEventInput, Spec } from '../../shared/contract.ts';
import { runAgent } from '../src/agent/loop.ts';
import { PRESETS, type ScriptStep } from '../src/agent/presets.ts';
import type { ModelProvider } from '../src/agent/provider.ts';
import { ScriptedProvider } from '../src/agent/scripted.ts';
import type { TestRunner } from '../src/sandbox/runner.ts';

const spec: Spec = {
  functionName: 'double',
  signature: 'double(n: number): number',
  description: 'Doubles a number.',
  criteria: ['doubles positive numbers'],
};

const goodTests = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { double } from './impl.ts';
test('doubles', () => assert.equal(double(2), 4));
`;
const goodImpl = 'export function double(n: number): number { return n * 2; }\n';

function collect() {
  const events: RunEventInput[] = [];
  return { events, emit: (e: RunEventInput) => events.push(e) };
}

/** A runner that passes only when the implementation contains "n * 2". */
const fakeRunner: TestRunner = async ({ implementation }) => {
  const ok = implementation.includes('n * 2');
  return { passed: ok ? 1 : 0, failed: ok ? 0 : 1, durationMs: 1, timedOut: false, output: ok ? '' : 'not ok 1' };
};

for (const preset of PRESETS) {
  test(`preset "${preset.id}" goes red, then green, with the real test runner`, async () => {
    const { events, emit } = collect();
    const result = await runAgent(preset.spec, new ScriptedProvider(preset.script), emit);

    const runs = events.filter((e) => e.type === 'test_run');
    assert.equal(runs.length, 2);
    assert.ok(runs[0]!.failed > 0, 'first implementation should fail some tests');
    assert.equal(runs[1]!.failed, 0);
    assert.equal(runs[1]!.passed, preset.spec.criteria.length);
    assert.equal(result.status, 'passed');
  });
}

test('tests are frozen after the first test run', async () => {
  const steps: ScriptStep[] = [
    { tool: 'write_tests', input: { code: goodTests } },
    { tool: 'write_implementation', input: { code: 'export function double(n: number) { return n; }' } },
    { tool: 'run_tests', input: {} },
    { tool: 'write_tests', input: { code: goodTests.replace('4', '2') } },
  ];
  const { events, emit } = collect();
  await runAgent(spec, new ScriptedProvider(steps), emit, { runner: fakeRunner, maxTurns: 4 });

  const rejected = events.find((e) => e.type === 'tool_rejected');
  assert.ok(rejected && rejected.type === 'tool_rejected');
  assert.equal(rejected.tool, 'write_tests');
  assert.match(rejected.reason, /frozen/);
});

test('finish is refused until the current implementation is green', async () => {
  const steps: ScriptStep[] = [
    { tool: 'write_tests', input: { code: goodTests } },
    { tool: 'write_implementation', input: { code: 'export function double(n: number) { return n; }' } },
    { tool: 'run_tests', input: {} },
    { tool: 'finish', input: { summary: 'done?' } },
    { tool: 'write_implementation', input: { code: goodImpl } },
    { tool: 'finish', input: { summary: 'not re-run yet' } },
    { tool: 'run_tests', input: {} },
    { tool: 'finish', input: { summary: 'green now' } },
  ];
  const { events, emit } = collect();
  const result = await runAgent(spec, new ScriptedProvider(steps), emit, { runner: fakeRunner });

  const refusals = events.filter((e) => e.type === 'tool_rejected' && e.tool === 'finish');
  assert.equal(refusals.length, 2);
  assert.equal(result.status, 'passed');
  assert.equal(result.reason, 'green now');
});

test('the quality gate blocks bad code before it is saved', async () => {
  const steps: ScriptStep[] = [
    { tool: 'write_tests', input: { code: goodTests } },
    { tool: 'write_implementation', input: { code: "import fs from 'node:fs';\nexport function double(n: number) { return n * 2; }" } },
  ];
  const { events, emit } = collect();
  const result = await runAgent(spec, new ScriptedProvider(steps), emit, { runner: fakeRunner, maxTurns: 2 });

  const gate = events.find((e) => e.type === 'gate' && e.target === 'implementation');
  assert.ok(gate && gate.type === 'gate' && !gate.ok);
  assert.equal(result.implementation, null);
});

test('stops when the test-run budget is used up', async () => {
  const bad = 'export function double(n: number) { return n; }';
  const steps: ScriptStep[] = [
    { tool: 'write_tests', input: { code: goodTests } },
    { tool: 'write_implementation', input: { code: bad } },
    { tool: 'run_tests', input: {} },
    { tool: 'run_tests', input: {} },
  ];
  const { emit } = collect();
  const result = await runAgent(spec, new ScriptedProvider(steps), emit, { runner: fakeRunner, maxTestRuns: 2 });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /after 2 runs/);
});

test('reports an error when the model call fails', async () => {
  const broken: ModelProvider = {
    mode: 'claude',
    model: 'test',
    nextTurn: async () => {
      throw new Error('network down');
    },
  };
  const { events, emit } = collect();
  const result = await runAgent(spec, broken, emit);
  assert.equal(result.status, 'error');
  assert.match(result.reason, /network down/);
  assert.equal(events.at(-1)?.type, 'finished');
});

test('fails when the agent stops without finishing', async () => {
  const { emit } = collect();
  const result = await runAgent(spec, new ScriptedProvider([]), emit);
  assert.equal(result.status, 'failed');
});
