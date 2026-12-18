import type { ScriptStep } from './presets.ts';
import type { ModelProvider, Turn } from './provider.ts';

/**
 * Offline stand-in for the model: replays a recorded sequence of tool calls.
 * Only the model's decisions are scripted. The loop, the quality gate and the
 * test runner all run for real, so a broken step would still fail the run.
 */
export class ScriptedProvider implements ModelProvider {
  readonly mode = 'scripted' as const;
  readonly model = null;
  private readonly steps: ScriptStep[];
  private index = 0;

  constructor(steps: ScriptStep[]) {
    this.steps = steps;
  }

  async nextTurn(): Promise<Turn> {
    const step = this.steps[this.index];
    this.index += 1;

    if (!step) {
      return {
        rawContent: [{ type: 'text', text: 'Script finished.' }],
        texts: ['Script finished.'],
        toolUses: [],
        stopReason: 'end_turn',
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    }

    const id = `toolu_scripted_${this.index}`;
    const texts = step.note ? [step.note] : [];
    return {
      rawContent: [
        ...texts.map((text) => ({ type: 'text' as const, text })),
        { type: 'tool_use' as const, id, name: step.tool, input: step.input },
      ],
      texts,
      toolUses: [{ id, name: step.tool, input: step.input }],
      stopReason: 'tool_use',
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}
