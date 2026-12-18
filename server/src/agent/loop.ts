import type { RunEventInput, RunStatus, Spec } from '../../../shared/contract.ts';
import { checkCode } from '../sandbox/gate.ts';
import { runTests as defaultRunner, type TestRunner } from '../sandbox/runner.ts';
import type { MessageParam, ModelProvider, ToolDefinition, ToolUse } from './provider.ts';

// The TDD agent loop. The model decides what to do next through four tools;
// this file owns the rules it cannot break:
//
//  1. Tests come first, and every acceptance criterion needs a test.
//  2. After the first test run the tests are frozen: they are the contract,
//     so the agent can only make them pass by fixing the implementation.
//  3. All code passes the static quality gate before it is saved or run.
//  4. "finish" is only accepted when the latest implementation is green.
//  5. Budgets on model turns and test runs, so a stuck agent stops.

export interface LoopOptions {
  maxTurns?: number;
  maxTestRuns?: number;
  runner?: TestRunner;
}

export interface LoopResult {
  status: Exclude<RunStatus, 'running'>;
  reason: string;
  tests: string | null;
  implementation: string | null;
  turns: number;
  testRuns: number;
}

export type Emit = (event: RunEventInput) => void;

export const TOOLS: ToolDefinition[] = [
  {
    name: 'write_tests',
    description:
      'Save the test file (impl.test.ts). Use node:test and node:assert/strict, import the function from "./impl.ts", and write at least one test per acceptance criterion. Only allowed before the first run_tests call: after that the tests are frozen.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { code: { type: 'string', description: 'Full contents of impl.test.ts' } },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'write_implementation',
    description:
      'Save the implementation file (impl.ts), replacing any previous version. It must export the requested function and must not import anything.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { code: { type: 'string', description: 'Full contents of impl.ts' } },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'run_tests',
    description:
      'Run the saved tests against the saved implementation. Returns pass/fail counts and the output of failing tests.',
    strict: true,
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'finish',
    description:
      'End the task. Only accepted when the latest implementation has passed every test. Give a one or two sentence summary.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { summary: { type: 'string' } },
      required: ['summary'],
      additionalProperties: false,
    },
  },
];

export const SYSTEM_PROMPT = `You are a test-driven development agent. You implement one TypeScript function from a spec.

Work in this order:
1. write_tests: one or more tests per acceptance criterion, using node:test and node:assert/strict, importing the function from "./impl.ts".
2. write_implementation: the simplest clean code that meets the spec.
3. run_tests.
4. If tests fail, read the output and fix the implementation, then run_tests again. The tests are frozen after the first run: they are the contract, so never try to change them.
5. finish once everything passes.

Rules for both files: TypeScript that only uses erasable syntax (no enums, namespaces or constructor parameter properties). No I/O, timers, network, process, globalThis or eval. The implementation imports nothing. Prefer small, readable code over clever code.`;

export function buildTaskMessage(spec: Spec): string {
  const criteria = spec.criteria.map((c, i) => `${i + 1}. ${c}`).join('\n');
  return `Implement and export \`${spec.signature}\`.

${spec.description}

Acceptance criteria:
${criteria}`;
}

interface ToolOutcome {
  content: string;
  isError: boolean;
}

export async function runAgent(
  spec: Spec,
  provider: ModelProvider,
  emit: Emit,
  options: LoopOptions = {},
): Promise<LoopResult> {
  const maxTurns = options.maxTurns ?? 12;
  const maxTestRuns = options.maxTestRuns ?? 5;
  const runner = options.runner ?? defaultRunner;

  let tests: string | null = null;
  let implementation: string | null = null;
  let testsVersion = 0;
  let implVersion = 0;
  let testsFrozen = false;
  let testRuns = 0;
  /** True only when the current implementation passed the latest run. */
  let green = false;
  let finishedSummary: string | null = null;

  const messages: MessageParam[] = [{ role: 'user', content: buildTaskMessage(spec) }];

  const result = (status: LoopResult['status'], reason: string, turns: number): LoopResult => {
    emit({ type: 'finished', status, reason, turns, testRuns });
    return { status, reason, tests, implementation, turns, testRuns };
  };

  async function execute(tool: ToolUse): Promise<ToolOutcome> {
    emit({ type: 'tool_call', tool: tool.name });
    const input = (tool.input ?? {}) as Record<string, unknown>;

    const reject = (reason: string): ToolOutcome => {
      emit({ type: 'tool_rejected', tool: tool.name, reason });
      return { content: reason, isError: true };
    };

    switch (tool.name) {
      case 'write_tests': {
        if (testsFrozen) {
          return reject(
            'Tests are frozen after the first test run: they are the contract. Fix the implementation instead.',
          );
        }
        if (typeof input['code'] !== 'string') return reject('Missing string field "code".');
        const gate = checkCode(input['code'], 'tests', {
          functionName: spec.functionName,
          minTests: spec.criteria.length,
        });
        emit({ type: 'gate', target: 'tests', ok: gate.ok, problems: gate.problems });
        if (!gate.ok) return reject(`Quality gate rejected the tests:\n- ${gate.problems.join('\n- ')}`);
        tests = input['code'];
        testsVersion += 1;
        emit({ type: 'artifact', kind: 'tests', version: testsVersion, code: tests });
        return { content: `Saved impl.test.ts (version ${testsVersion}).`, isError: false };
      }

      case 'write_implementation': {
        if (typeof input['code'] !== 'string') return reject('Missing string field "code".');
        const gate = checkCode(input['code'], 'implementation', { functionName: spec.functionName });
        emit({ type: 'gate', target: 'implementation', ok: gate.ok, problems: gate.problems });
        if (!gate.ok) {
          return reject(`Quality gate rejected the implementation:\n- ${gate.problems.join('\n- ')}`);
        }
        implementation = input['code'];
        implVersion += 1;
        green = false;
        emit({ type: 'artifact', kind: 'implementation', version: implVersion, code: implementation });
        return { content: `Saved impl.ts (version ${implVersion}).`, isError: false };
      }

      case 'run_tests': {
        if (tests === null) return reject('Write the tests first (write_tests).');
        if (implementation === null) return reject('Write the implementation first (write_implementation).');
        if (testRuns >= maxTestRuns) return reject(`Test-run budget of ${maxTestRuns} is used up.`);

        testsFrozen = true;
        testRuns += 1;
        const run = await runner({ tests, implementation });
        green = run.failed === 0 && run.passed > 0 && !run.timedOut;
        emit({
          type: 'test_run',
          attempt: testRuns,
          passed: run.passed,
          failed: run.failed,
          durationMs: run.durationMs,
          output: run.output,
        });
        const header = `${run.passed} passed, ${run.failed} failed (run ${testRuns} of ${maxTestRuns}).`;
        return { content: green ? `${header} All tests pass.` : `${header}\n\n${run.output}`, isError: false };
      }

      case 'finish': {
        if (!green) {
          return reject('finish is only accepted after the current implementation passes run_tests.');
        }
        finishedSummary = typeof input['summary'] === 'string' ? input['summary'] : 'Done.';
        return { content: 'Finished.', isError: false };
      }

      default:
        return reject(`Unknown tool "${tool.name}".`);
    }
  }

  for (let turn = 1; turn <= maxTurns; turn++) {
    let response;
    try {
      response = await provider.nextTurn({ system: SYSTEM_PROMPT, messages, tools: TOOLS });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return result('error', `Model call failed: ${message}`, turn);
    }

    emit({
      type: 'usage',
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
    });
    for (const text of response.texts) {
      if (text.trim()) emit({ type: 'agent_note', text: text.trim() });
    }

    if (response.stopReason === 'refusal') return result('error', 'The model declined the request.', turn);
    if (response.stopReason === 'max_tokens') return result('error', 'The model hit its output limit.', turn);

    messages.push({ role: 'assistant', content: response.rawContent });

    if (response.toolUses.length === 0) {
      return result('failed', 'The agent stopped without finishing on green tests.', turn);
    }

    // All tool results go back in one user message.
    const toolResults = [];
    for (const tool of response.toolUses) {
      const outcome = await execute(tool);
      toolResults.push({
        type: 'tool_result' as const,
        tool_use_id: tool.id,
        content: outcome.content,
        is_error: outcome.isError,
      });
    }
    messages.push({ role: 'user', content: toolResults });

    if (finishedSummary !== null) return result('passed', finishedSummary, turn);
    if (testRuns >= maxTestRuns && !green) {
      return result('failed', `Tests still failing after ${maxTestRuns} runs.`, turn);
    }
  }

  return result('failed', `Stopped after ${maxTurns} model turns without green tests.`, maxTurns);
}
