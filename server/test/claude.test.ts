import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Anthropic from '@anthropic-ai/sdk';
import { ClaudeProvider } from '../src/agent/claude.ts';
import { TOOLS } from '../src/agent/loop.ts';

// No network: a fake client records the request and returns a canned response.
function fakeClient(response: unknown) {
  const calls: Array<Record<string, unknown>> = [];
  const client = {
    beta: {
      messages: {
        create: async (params: Record<string, unknown>) => {
          calls.push(params);
          return response;
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const response = {
  stop_reason: 'tool_use',
  usage: { input_tokens: 120, output_tokens: 45 },
  content: [
    { type: 'thinking', thinking: '', signature: 'sig' },
    { type: 'text', text: 'Writing the tests first.' },
    { type: 'tool_use', id: 'toolu_1', name: 'write_tests', input: { code: 'x' } },
  ],
};

test('sends the model, tools, effort and refusal fallback', async () => {
  const { client, calls } = fakeClient(response);
  const provider = new ClaudeProvider(client, 'claude-opus-5-5');
  await provider.nextTurn({ system: 'sys', messages: [{ role: 'user', content: 'hi' }], tools: TOOLS });

  const params = calls[0]!;
  assert.equal(params['model'], 'claude-opus-5-5');
  assert.equal(params['system'], 'sys');
  assert.equal(params['tools'], TOOLS);
  assert.deepEqual(params['output_config'], { effort: 'high' });
  assert.deepEqual(params['betas'], ['server-side-fallback-2026-07-01']);
  assert.equal(params['fallbacks'], 'default');
});

test('maps the response and keeps the raw content (thinking blocks) for history', async () => {
  const { client } = fakeClient(response);
  const turn = await new ClaudeProvider(client).nextTurn({ system: '', messages: [], tools: TOOLS });

  assert.deepEqual(turn.texts, ['Writing the tests first.']);
  assert.deepEqual(turn.toolUses, [{ id: 'toolu_1', name: 'write_tests', input: { code: 'x' } }]);
  assert.equal(turn.rawContent, response.content);
  assert.deepEqual(turn.usage, { inputTokens: 120, outputTokens: 45 });
});

test('every tool uses a strict schema that rejects extra fields', () => {
  for (const tool of TOOLS) {
    assert.equal(tool.strict, true, tool.name);
    assert.equal(tool.input_schema.additionalProperties, false, tool.name);
  }
});
