import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Runs the agent's tests against the agent's implementation in a throwaway
// directory, using Node's built-in test runner. Node 24 strips TypeScript types
// itself, so the generated code runs without a build step or any dependency.
//
// Isolation is limited: a separate process, a temp directory, a near-empty
// environment and a hard timeout. The static gate (gate.ts) runs first.

export interface TestRunResult {
  passed: number;
  failed: number;
  durationMs: number;
  timedOut: boolean;
  /** Trimmed runner output, fed back to the agent when tests fail. */
  output: string;
}

export interface RunTestsInput {
  tests: string;
  implementation: string;
}

export type TestRunner = (input: RunTestsInput) => Promise<TestRunResult>;

const TIMEOUT_MS = 15_000;
const MAX_OUTPUT_CHARS = 6_000;

export const runTests: TestRunner = async ({ tests, implementation }) => {
  const dir = await mkdtemp(join(tmpdir(), 'atf-run-'));
  const started = performance.now();
  try {
    await writeFile(join(dir, 'package.json'), '{ "type": "module" }\n');
    await writeFile(join(dir, 'impl.ts'), implementation);
    await writeFile(join(dir, 'impl.test.ts'), tests);

    const { output, timedOut } = await runNode(dir, [
      '--test',
      '--test-reporter=tap',
      '--disable-warning=ExperimentalWarning',
      'impl.test.ts',
    ]);
    const durationMs = Math.round(performance.now() - started);
    const passed = readCount(output, 'pass');
    let failed = readCount(output, 'fail');
    // A syntax error or a missing export fails before any test runs.
    if (passed === 0 && failed === 0) failed = 1;
    return { passed, failed, durationMs, timedOut, output: trimOutput(output, timedOut) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

function runNode(cwd: string, args: string[]): Promise<{ output: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { NODE_OPTIONS: '' };
    // Windows needs SystemRoot to start a process at all.
    if (process.env['SystemRoot']) env['SystemRoot'] = process.env['SystemRoot'];

    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true });
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ output, timedOut });
    });
  });
}

function readCount(tap: string, label: 'pass' | 'fail'): number {
  const match = tap.match(new RegExp(`^# ${label} (\\d+)`, 'm'));
  return match?.[1] ? Number(match[1]) : 0;
}

function trimOutput(output: string, timedOut: boolean): string {
  // Keep failures and the summary; drop the noisy passing-test lines.
  const lines = output.split(/\r?\n/).filter((line) => !/^\s*ok \d+ /.test(line));
  let text = lines.join('\n').trim();
  if (timedOut) text = `Timed out after ${TIMEOUT_MS / 1000}s (infinite loop?)\n${text}`;
  return text.length > MAX_OUTPUT_CHARS ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n…(truncated)` : text;
}
