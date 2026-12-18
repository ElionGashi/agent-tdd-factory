import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { RunMode } from '../../shared/contract.ts';
import { ClaudeProvider, DEFAULT_MODEL } from './agent/claude.ts';
import { createApp } from './http.ts';

const port = Number(process.env['PORT'] ?? 3000);
const model = process.env['ATF_MODEL'] ?? DEFAULT_MODEL;

// Claude mode when an API key is present, otherwise the offline scripted demo.
// ATF_MODE=scripted forces the demo even with a key.
const hasKey = Boolean(process.env['ANTHROPIC_API_KEY'] || process.env['ANTHROPIC_AUTH_TOKEN']);
const mode: RunMode = process.env['ATF_MODE'] === 'scripted' || !hasKey ? 'scripted' : 'claude';

const staticDir = fileURLToPath(new URL('../../web/dist/web/browser', import.meta.url));

const server = createApp({
  mode,
  model: mode === 'claude' ? model : null,
  createClaudeProvider: () => new ClaudeProvider(undefined, model),
  staticDir: existsSync(staticDir) ? staticDir : undefined,
});

server.listen(port, () => {
  console.log(`agent-tdd-factory on http://localhost:${port}`);
  console.log(
    mode === 'claude'
      ? `Mode: claude (${model})`
      : 'Mode: scripted (offline demo; set ANTHROPIC_API_KEY for live Claude runs)',
  );
  if (!existsSync(staticDir)) console.log('Web app not built yet: run "npm run build" in the repo root.');
});
