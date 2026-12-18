import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCode, countTests } from '../src/sandbox/gate.ts';

const opts = { functionName: 'slugify', minTests: 2 };

test('accepts a clean implementation', () => {
  const result = checkCode('export function slugify(s: string): string {\n  return s;\n}\n', 'implementation', opts);
  assert.deepEqual(result, { ok: true, problems: [] });
});

test('accepts an exported arrow function', () => {
  const result = checkCode('export const slugify = (s: string) => s;\n', 'implementation', opts);
  assert.equal(result.ok, true);
});

test('rejects imports in the implementation', () => {
  const code = "import { readFileSync } from 'node:fs';\nexport function slugify(s: string) { return s; }\n";
  const result = checkCode(code, 'implementation', opts);
  assert.equal(result.ok, false);
  assert.match(result.problems.join(), /import "node:fs" is not allowed/);
});

test('rejects a missing export', () => {
  const result = checkCode('function slugify(s: string) { return s; }\n', 'implementation', opts);
  assert.match(result.problems.join(), /must export a function named "slugify"/);
});

test('rejects process, eval and dynamic import', () => {
  const code = `export function slugify(s: string) {
  eval('1');
  import('node:fs');
  return process.env.HOME ?? s;
}`;
  const problems = checkCode(code, 'implementation', opts).problems.join('\n');
  assert.match(problems, /eval/);
  assert.match(problems, /dynamic import/);
  assert.match(problems, /process/);
});

test('rejects enums because Node can only strip erasable TypeScript', () => {
  const code = 'enum Mode { A }\nexport function slugify(s: string) { return s; }\n';
  assert.match(checkCode(code, 'implementation', opts).problems.join(), /enums/);
});

test('does not mistake Array.from on an export line for an import', () => {
  const code = "export function slugify(s: string) { return Array.from('ab').join(s); }\n";
  assert.equal(checkCode(code, 'implementation', opts).ok, true);
});

test('tests may import node:test, node:assert and ./impl.ts only', () => {
  const good = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from './impl.ts';
test('a', () => assert.equal(slugify('a'), 'a'));
test('b', () => assert.equal(slugify('b'), 'b'));
`;
  assert.equal(checkCode(good, 'tests', opts).ok, true);

  const bad = `${good}import fs from 'node:fs';\n`;
  assert.match(checkCode(bad, 'tests', opts).problems.join(), /import "node:fs" is not allowed/);
});

test('needs at least one test per acceptance criterion', () => {
  const code = `import { test } from 'node:test';
import { slugify } from './impl.ts';
test('only one', () => {});
`;
  const result = checkCode(code, 'tests', { functionName: 'slugify', minTests: 3 });
  assert.match(result.problems.join(), /found 1 test case\(s\), need at least 3/);
});

test('counts test() and it() cases', () => {
  assert.equal(countTests("test('a', () => {});\nit(\"b\", () => {});\nit(`c`, () => {});"), 3);
});
