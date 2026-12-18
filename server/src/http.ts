import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { HealthResponse, RunEvent, RunMode, StartRunRequest } from '../../shared/contract.ts';
import type { LoopOptions } from './agent/loop.ts';
import { findPreset, PRESETS } from './agent/presets.ts';
import type { ModelProvider } from './agent/provider.ts';
import { ScriptedProvider } from './agent/scripted.ts';
import { MAX_ACTIVE_RUNS, RunStore } from './runs.ts';
import { parseSpec } from './spec.ts';

export interface AppConfig {
  mode: RunMode;
  model: string | null;
  /** Creates a Claude-backed provider (only used in claude mode). */
  createClaudeProvider?: () => ModelProvider;
  /** Built Angular app to serve, if present. */
  staticDir?: string;
  loopOptions?: LoopOptions;
}

const MAX_BODY_BYTES = 64 * 1024;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

export function createApp(config: AppConfig): Server {
  const store = new RunStore();

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/api/health') {
        const body: HealthResponse = { ok: true, mode: config.mode, model: config.model };
        return json(res, 200, body);
      }

      if (req.method === 'GET' && path === '/api/presets') {
        return json(res, 200, PRESETS.map(({ id, title, spec }) => ({ id, title, spec })));
      }

      if (req.method === 'POST' && path === '/api/runs') {
        if (store.activeCount() >= MAX_ACTIVE_RUNS) {
          return json(res, 429, { error: `At most ${MAX_ACTIVE_RUNS} runs at a time. Try again shortly.` });
        }
        const body = (await readJson(req)) as StartRunRequest | null;
        if (body === null) return json(res, 400, { error: 'Body must be JSON.' });

        const preset = body.presetId ? findPreset(body.presetId) : undefined;
        if (body.presetId && !preset) return json(res, 404, { error: 'Unknown preset.' });

        let provider: ModelProvider;
        let spec = preset?.spec;
        if (config.mode === 'scripted') {
          if (!preset) {
            return json(res, 400, {
              error: 'Offline (scripted) mode only runs the presets. Set ANTHROPIC_API_KEY to run your own spec.',
            });
          }
          provider = new ScriptedProvider(preset.script);
        } else {
          if (!spec) {
            const parsed = parseSpec(body.spec);
            if ('problems' in parsed) return json(res, 400, { error: parsed.problems.join('; ') });
            spec = parsed.spec;
          }
          if (!config.createClaudeProvider) return json(res, 500, { error: 'Claude provider not configured.' });
          provider = config.createClaudeProvider();
        }

        const runId = store.start(spec!, provider, config.loopOptions);
        return json(res, 201, { runId });
      }

      const eventsMatch = path.match(/^\/api\/runs\/([\w-]+)\/events$/);
      if (req.method === 'GET' && eventsMatch?.[1]) {
        return streamEvents(store, eventsMatch[1], req, res);
      }

      if (path.startsWith('/api/')) return json(res, 404, { error: 'Not found.' });
      if (req.method === 'GET' && config.staticDir) return serveStatic(config.staticDir, path, res);
      return json(res, 404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      if (!res.headersSent) json(res, 500, { error: 'Internal error.' });
      else res.end();
    }
  });
}

function streamEvents(store: RunStore, id: string, req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  const send = (event: RunEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event.type === 'finished') res.end();
  };

  const unsubscribe = store.subscribe(id, send);
  if (!unsubscribe) {
    res.write(`event: missing\ndata: {}\n\n`);
    res.end();
    return;
  }
  req.on('close', unsubscribe);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function serveStatic(root: string, urlPath: string, res: ServerResponse): Promise<void> {
  const base = resolve(root);
  const candidate = resolve(join(base, normalize(decodeURIComponent(urlPath))));
  // Never serve anything outside the build folder.
  const inside = candidate === base || candidate.startsWith(base + sep);
  let file = inside ? candidate : join(base, 'index.html');
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    file = join(base, 'index.html'); // Single-page app fallback.
  }
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    json(res, 404, { error: 'Build the web app first: npm run build' });
  }
}
