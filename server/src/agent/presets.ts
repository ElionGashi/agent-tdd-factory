import type { Preset } from '../../../shared/contract.ts';

// Example specs. In Claude mode any spec works; in scripted (offline) mode only
// these presets run, because each one ships with a recorded script below.

export interface ScriptStep {
  note?: string;
  tool: 'write_tests' | 'write_implementation' | 'run_tests' | 'finish';
  input: Record<string, string>;
}

export interface ScriptedPreset extends Preset {
  /**
   * A fixed sequence of agent turns used when no API key is set. The first
   * implementation is deliberately wrong, so the demo shows the real
   * fail -> fix -> pass loop: the tests and the gate really run every time.
   */
  script: ScriptStep[];
}

const slugifyTests = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from './impl.ts';

test('lowercases and joins words with single hyphens', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
});

test('strips diacritics', () => {
  assert.equal(slugify('Prishtinë Çarshi'), 'prishtine-carshi');
});

test('removes characters that are not letters, digits or hyphens', () => {
  assert.equal(slugify('Angular & AI!'), 'angular-ai');
});

test('collapses repeated separators and trims hyphens at the ends', () => {
  assert.equal(slugify('  --Hello---World--  '), 'hello-world');
});

test('returns an empty string when nothing usable is left', () => {
  assert.equal(slugify('!!!'), '');
});
`;

const slugifyFirstTry = `export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
}
`;

const slugifyFixed = `export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
`;

const durationTests = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDuration } from './impl.ts';

test('parses single units', () => {
  assert.equal(parseDuration('45s'), 45);
  assert.equal(parseDuration('2m'), 120);
  assert.equal(parseDuration('1h'), 3600);
});

test('parses combined units', () => {
  assert.equal(parseDuration('1h30m'), 5400);
  assert.equal(parseDuration('2m5s'), 125);
});

test('allows whitespace between parts', () => {
  assert.equal(parseDuration('1h 15m 10s'), 4510);
});

test('throws a RangeError on empty or invalid input', () => {
  for (const bad of ['', 'abc', '5x']) {
    assert.throws(() => parseDuration(bad), RangeError);
  }
});

test('throws a RangeError when a unit repeats', () => {
  assert.throws(() => parseDuration('1m2m'), RangeError);
});
`;

const durationFirstTry = `const SECONDS: Record<string, number> = { h: 3600, m: 60, s: 1 };

export function parseDuration(text: string): number {
  let total = 0;
  for (const [, amount, unit] of text.matchAll(/(\\d+)\\s*([hms])/g)) {
    total += Number(amount) * SECONDS[unit];
  }
  return total;
}
`;

const durationFixed = `const SECONDS: Record<string, number> = { h: 3600, m: 60, s: 1 };
const PART = /(\\d+)\\s*([hms])/y;

export function parseDuration(text: string): number {
  const input = text.trim();
  if (input === '') throw new RangeError('Duration is empty');

  const seen = new Set<string>();
  let total = 0;
  let index = 0;
  while (index < input.length) {
    PART.lastIndex = index;
    const match = PART.exec(input);
    if (!match) throw new RangeError(\`Invalid duration near "\${input.slice(index)}"\`);

    const [whole, amount, unit] = match;
    if (seen.has(unit)) throw new RangeError(\`Unit "\${unit}" appears more than once\`);
    seen.add(unit);

    total += Number(amount) * SECONDS[unit];
    index += whole.length;
    while (input[index] === ' ') index++;
  }
  return total;
}
`;

function standardScript(tests: string, firstTry: string, fixed: string, summary: string): ScriptStep[] {
  return [
    {
      note: 'Writing one test per acceptance criterion first. After the first run they are the contract.',
      tool: 'write_tests',
      input: { code: tests },
    },
    { note: 'Now a first, simple implementation.', tool: 'write_implementation', input: { code: firstTry } },
    { tool: 'run_tests', input: {} },
    {
      note: 'Some tests fail. Fixing the implementation from the failure output; the tests stay frozen.',
      tool: 'write_implementation',
      input: { code: fixed },
    },
    { tool: 'run_tests', input: {} },
    { tool: 'finish', input: { summary } },
  ];
}

export const PRESETS: ScriptedPreset[] = [
  {
    id: 'slugify',
    title: 'slugify: URL-safe slugs',
    spec: {
      functionName: 'slugify',
      signature: 'slugify(input: string): string',
      description: 'Turn a title into a lowercase, URL-safe slug.',
      criteria: [
        'Lowercases and joins words with single hyphens ("Hello World" -> "hello-world")',
        'Strips diacritics ("Prishtinë Çarshi" -> "prishtine-carshi")',
        'Removes characters that are not letters, digits or hyphens ("Angular & AI!" -> "angular-ai")',
        'Collapses repeated separators and trims hyphens at the ends ("  --Hello---World--  " -> "hello-world")',
        'Returns an empty string when nothing usable is left ("!!!" -> "")',
      ],
    },
    script: standardScript(
      slugifyTests,
      slugifyFirstTry,
      slugifyFixed,
      'All 5 criteria pass. Fix after the first run: trim leading/trailing hyphens.',
    ),
  },
  {
    id: 'parse-duration',
    title: 'parseDuration: "1h 30m" to seconds',
    spec: {
      functionName: 'parseDuration',
      signature: 'parseDuration(text: string): number',
      description: 'Parse a short duration such as "1h 30m" into a number of seconds.',
      criteria: [
        'Parses single units ("45s" -> 45, "2m" -> 120, "1h" -> 3600)',
        'Parses combined units ("1h30m" -> 5400, "2m5s" -> 125)',
        'Allows whitespace between parts ("1h 15m 10s" -> 4510)',
        'Throws a RangeError on empty or invalid input ("", "abc", "5x")',
        'Throws a RangeError when a unit repeats ("1m2m")',
      ],
    },
    script: standardScript(
      durationTests,
      durationFirstTry,
      durationFixed,
      'All 5 criteria pass. Fix after the first run: reject empty/invalid input and repeated units.',
    ),
  },
];

export function findPreset(id: string): ScriptedPreset | undefined {
  return PRESETS.find((preset) => preset.id === id);
}
