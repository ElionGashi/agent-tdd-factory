import Anthropic from '@anthropic-ai/sdk';
import type { ModelProvider, Turn, TurnRequest } from './provider.ts';

export const DEFAULT_MODEL = 'claude-opus-5-5';

/** Calls Claude through the official Anthropic SDK. */
export class ClaudeProvider implements ModelProvider {
  readonly mode = 'claude' as const;
  readonly model: string;
  private readonly client: Anthropic;

  constructor(client: Anthropic = new Anthropic(), model: string = DEFAULT_MODEL) {
    this.client = client;
    this.model = model;
  }

  async nextTurn({ system, messages, tools }: TurnRequest): Promise<Turn> {
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      system,
      messages,
      tools,
      // Coding with a test loop is where higher effort pays off.
      output_config: { effort: 'high' },
      // If a safety classifier declines, the API retries on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });

    const texts: string[] = [];
    const toolUses: Turn['toolUses'] = [];
    for (const block of response.content) {
      if (block.type === 'text') texts.push(block.text);
      if (block.type === 'tool_use') {
        toolUses.push({ id: block.id, name: block.name, input: block.input });
      }
    }

    return {
      // Thinking blocks must go back unchanged, so keep the content as-is.
      rawContent: response.content,
      texts,
      toolUses,
      stopReason: response.stop_reason,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
    };
  }
}
