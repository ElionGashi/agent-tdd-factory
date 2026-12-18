// The contract between the agent server and the Angular dashboard.
// Both sides import these types, so a change here breaks the build on both
// sides instead of silently breaking the event stream at runtime.

export interface Spec {
  /** Name of the exported function the agent must implement, e.g. "slugify". */
  functionName: string;
  /** TypeScript signature, e.g. "slugify(input: string): string". */
  signature: string;
  /** One or two sentences on what the function is for. */
  description: string;
  /** Acceptance criteria. Each one must be covered by at least one test. */
  criteria: string[];
}

export interface Preset {
  id: string;
  title: string;
  spec: Spec;
}

export type RunMode = 'claude' | 'scripted';
export type RunStatus = 'running' | 'passed' | 'failed' | 'error';
export type ArtifactKind = 'tests' | 'implementation';

export type RunEvent =
  | { type: 'run_started'; runId: string; mode: RunMode; spec: Spec; at: number }
  | { type: 'agent_note'; text: string; at: number }
  | { type: 'tool_call'; tool: string; at: number }
  | { type: 'gate'; target: ArtifactKind; ok: boolean; problems: string[]; at: number }
  | { type: 'artifact'; kind: ArtifactKind; version: number; code: string; at: number }
  | { type: 'tool_rejected'; tool: string; reason: string; at: number }
  | {
      type: 'test_run';
      attempt: number;
      passed: number;
      failed: number;
      durationMs: number;
      output: string;
      at: number;
    }
  | { type: 'usage'; inputTokens: number; outputTokens: number; at: number }
  | {
      type: 'finished';
      status: Exclude<RunStatus, 'running'>;
      reason: string;
      turns: number;
      testRuns: number;
      at: number;
    };

/** A RunEvent before the emitter stamps it with a time. */
export type RunEventInput = RunEvent extends infer E
  ? E extends { at: number }
    ? Omit<E, 'at'>
    : never
  : never;

export interface HealthResponse {
  ok: true;
  mode: RunMode;
  model: string | null;
}

export interface StartRunRequest {
  presetId?: string;
  spec?: Spec;
}

export interface StartRunResponse {
  runId: string;
}
