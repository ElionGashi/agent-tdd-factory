import type Anthropic from '@anthropic-ai/sdk';

// A "model provider" produces the next assistant turn of the agent loop.
// The loop (loop.ts) owns tools, guardrails and events; providers only talk to
// a model. That keeps the loop testable without network access.

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ToolDefinition = Anthropic.Beta.Messages.BetaTool;

export interface ToolUse {
  id: string;
  name: string;
  input: unknown;
}

export interface Turn {
  /** Assistant content exactly as returned, appended to history unchanged. */
  rawContent: NonNullable<MessageParam['content']>;
  texts: string[];
  toolUses: ToolUse[];
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
}

export interface TurnRequest {
  system: string;
  messages: MessageParam[];
  tools: ToolDefinition[];
}

export interface ModelProvider {
  readonly mode: 'claude' | 'scripted';
  readonly model: string | null;
  nextTurn(request: TurnRequest): Promise<Turn>;
}
