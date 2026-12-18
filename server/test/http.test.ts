import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { RunEvent } from '../../shared/contract.ts';
import { createApp } from '../src/http.ts';
import { parseSpec } from '../src/spec.ts';

let server: Server;
let base: string;

before(async () => {
  server = createApp({ mode: 'scripted', model: null });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

async function readEvents(runId: string): Promise<RunEvent[]> {
  const res = await fetch(`${base}/api/runs/${runId}/events`);
  const text = await res.text(); // The server closes the stream after "finished".
  return text
    .split('\n\n')
    .filter((chunk) => chunk.startsWith('data: '))
    .map((chunk) => JSON.parse(chunk.slice(6)) as RunEvent);
}

test('health reports the mode', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.deepEqual(await res.json(), { ok: true, mode: 'scripted', model: null });
});

test('lists presets without their scripts', async () => {
  const presets = (await (await fetch(`${base}/api/presets`)).json()) as Array<Record<string, unknown>>;
  assert.ok(presets.length >= 2);
  assert.equal(presets[0]!['script'], undefined);
});

test('runs a preset and streams the full event history over SSE', async () => {
  const res = await fetch(`${base}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ presetId: 'slugify' }),
  });
  assert.equal(res.status, 201);
  const { runId } = (await res.json()) as { runId: string };

  const events = await readEvents(runId);
  assert.equal(events[0]?.type, 'run_started');
  const finished = events.at(-1);
  assert.ok(finished?.type === 'finished');
  assert.equal(finished.status, 'passed');
  assert.equal(events.filter((e) => e.type === 'test_run').length, 2);

  // A client that connects after the run ended still gets everything.
  const replay = await readEvents(runId);
  assert.equal(replay.length, events.length);
});

test('scripted mode refuses custom specs', async () => {
  const res = await fetch(`${base}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ spec: { functionName: 'f' } }),
  });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /ANTHROPIC_API_KEY/);
});

test('rejects bad JSON and unknown presets', async () => {
  const bad = await fetch(`${base}/api/runs`, { method: 'POST', body: '{nope' });
  assert.equal(bad.status, 400);
  const unknown = await fetch(`${base}/api/runs`, { method: 'POST', body: JSON.stringify({ presetId: 'x' }) });
  assert.equal(unknown.status, 404);
});

test('parseSpec validates and trims a custom spec', () => {
  const ok = parseSpec({
    functionName: 'clamp',
    signature: 'clamp(n: number, min: number, max: number): number',
    description: ' Keep n in range. ',
    criteria: [' returns min when n < min ', '', 42],
  });
  assert.ok('spec' in ok);
  assert.equal(ok.spec.description, 'Keep n in range.');
  assert.deepEqual(ok.spec.criteria, ['returns min when n < min']);

  const bad = parseSpec({ functionName: '1bad', signature: 'other()', description: '', criteria: [] });
  assert.ok('problems' in bad);
  assert.equal(bad.problems.length, 4);
});
