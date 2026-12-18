import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTests } from '../src/sandbox/runner.ts';

const tests = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { double } from './impl.ts';

test('doubles positive numbers', () => assert.equal(double(2), 4));
test('doubles negative numbers', () => assert.equal(double(-3), -6));
`;

test('reports all tests passing for a correct implementation', async () => {
  const result = await runTests({ tests, implementation: 'export function double(n: number): number { return n * 2; }\n' });
  assert.equal(result.passed, 2);
  assert.equal(result.failed, 0);
  assert.equal(result.timedOut, false);
});

test('reports failures and keeps the failure output for the agent', async () => {
  const result = await runTests({ tests, implementation: 'export function double(n: number): number { return Math.abs(n) * 2; }\n' });
  assert.equal(result.passed, 1);
  assert.equal(result.failed, 1);
  assert.match(result.output, /doubles negative numbers/);
});

test('counts a file that fails to load as a failure', async () => {
  const result = await runTests({ tests, implementation: 'export function double(n: number { return n; }\n' });
  assert.equal(result.passed, 0);
  assert.ok(result.failed >= 1);
});
