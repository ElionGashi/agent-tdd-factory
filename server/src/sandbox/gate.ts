import type { ArtifactKind } from '../../../shared/contract.ts';

// Static quality gate for AI-written code. It runs before anything executes.
//
// This is a review aid and a guard against obvious mistakes, NOT a security
// boundary: a regex check can be bypassed by determined code. The README says
// what a real sandbox would need (container / VM, no network, resource limits).

export interface GateResult {
  ok: boolean;
  problems: string[];
}

export interface GateOptions {
  /** The function the implementation must export. */
  functionName: string;
  /** Minimum number of test cases (one per acceptance criterion). */
  minTests?: number;
}

const MAX_CHARS = 20_000;

const ALLOWED_IMPORTS: Record<ArtifactKind, string[]> = {
  tests: ['node:test', 'node:assert', 'node:assert/strict', './impl.ts'],
  implementation: [],
};

const FORBIDDEN: Array<[RegExp, string]> = [
  [/\beval\s*\(/, 'eval() is not allowed'],
  [/\bnew\s+Function\s*\(/, 'new Function() is not allowed'],
  [/\brequire\s*\(/, 'require() is not allowed'],
  [/\bimport\s*\(/, 'dynamic import() is not allowed'],
  [/\bprocess\b/, 'access to process is not allowed'],
  [/\bglobalThis\b/, 'access to globalThis is not allowed'],
  [/\bfetch\s*\(/, 'network access (fetch) is not allowed'],
  [/\b(setInterval|setTimeout)\s*\(/, 'timers are not allowed'],
  [/^\s*(export\s+)?(const\s+)?enum\s/m, 'enums are not erasable TypeScript; use a union type'],
  [/^\s*(export\s+)?namespace\s/m, 'namespaces are not erasable TypeScript'],
];

// `import x from '...'`, `export { x } from '...'` and bare `import '...'`.
// `(?<![.\w])from` skips calls like Array.from('...') on an export line.
const IMPORT_SPECIFIER =
  /(?:^|\n)\s*(?:import|export)\b[^'"\n;]*?(?<![.\w])from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;

export function checkCode(code: string, target: ArtifactKind, options: GateOptions): GateResult {
  const problems: string[] = [];

  if (code.trim() === '') problems.push('file is empty');
  if (code.length > MAX_CHARS) problems.push(`file is longer than ${MAX_CHARS} characters`);

  for (const match of code.matchAll(IMPORT_SPECIFIER)) {
    const specifier = match[1] ?? match[2];
    if (specifier !== undefined && !ALLOWED_IMPORTS[target].includes(specifier)) {
      const allowed = ALLOWED_IMPORTS[target];
      problems.push(
        `import "${specifier}" is not allowed (allowed: ${allowed.length ? allowed.join(', ') : 'none'})`,
      );
    }
  }

  for (const [pattern, message] of FORBIDDEN) {
    if (pattern.test(code)) problems.push(message);
  }

  if (target === 'implementation') {
    const name = escapeRegExp(options.functionName);
    const exportsFunction = new RegExp(
      `export\\s+(?:async\\s+)?function\\s+${name}\\b|export\\s+const\\s+${name}\\b`,
    );
    if (!exportsFunction.test(code)) {
      problems.push(`must export a function named "${options.functionName}"`);
    }
  }

  if (target === 'tests') {
    if (!code.includes('./impl.ts')) problems.push('tests must import the function from "./impl.ts"');
    const testCount = countTests(code);
    const minTests = options.minTests ?? 1;
    if (testCount < minTests) {
      problems.push(
        `found ${testCount} test case(s), need at least ${minTests} (one per acceptance criterion)`,
      );
    }
  }

  return { ok: problems.length === 0, problems };
}

export function countTests(code: string): number {
  return [...code.matchAll(/\b(?:test|it)\s*\(\s*['"`]/g)].length;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
