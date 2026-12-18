# Agent TDD Factory

An AI agent that works **test-first**: it turns acceptance criteria into tests, writes the code, runs the tests, and fixes the code until everything is green. An **Angular** dashboard shows each step live.

It's a small model of an "AI software factory", where agents take part in development, testing and validation. The interesting part is not that a model writes code. It's the **rules around the agent** that make its output trustworthy:

- **Tests first, one per acceptance criterion.** A quality gate counts them.
- **The tests freeze after the first run.** They are the contract, so the agent can only reach green by fixing the implementation, never by weakening the tests.
- **Static quality gate before anything runs.** No imports in the implementation, no I/O, `process`, `eval`, timers or network, erasable TypeScript only.
- **"Done" means green.** `finish` is refused unless the *current* implementation passed the latest test run.
- **Budgets.** Limits on model turns and test runs, so a stuck agent stops instead of looping.
- **Self-healing loop.** Failing test output is fed back to the agent, which repairs the code.


## How it works

```
 Angular 22 (signals, reactive forms)            Node 24 + TypeScript (no build step)
┌──────────────────────────────┐  POST /api/runs  ┌─────────────────────────────────────────┐
│ SpecForm: preset or own spec │ ───────────────► │ RunStore ──► runAgent (agent loop)       │
│                              │                  │               │ tools: write_tests,      │
│ RunView: status, test runs,  │ ◄─────────────── │               │ write_implementation,    │
│ timeline, live code          │   SSE events     │               │ run_tests, finish        │
│  (reduceRun = pure reducer)  │  /api/runs/:id/  │               ▼                          │
└──────────────────────────────┘     events       │  ModelProvider ── Claude (Anthropic SDK) │
          ▲                                       │       or ScriptedProvider (offline)     │
          │ shared/contract.ts: one typed event   │  Quality gate ──► test sandbox          │
          └── contract imported by both sides ────│  (static checks)   (node --test, temp   │
                                                  │                     dir, timeout)       │
                                                  └─────────────────────────────────────────┘
```

1. The browser sends a spec: function signature, description and acceptance criteria.
2. The server starts the agent loop. Each turn, the model picks a tool. The loop enforces the rules above and emits typed events.
3. Code passes the **quality gate**, then runs in a throwaway directory with Node's built-in test runner. Node 24 strips TypeScript types itself, so there is no compiler step and no dependency in the sandbox.
4. Events stream to Angular over **Server-Sent Events**. A pure reducer (`run-state.ts`) folds them into the view state, held in signals.

## Run it

Needs **Node 24+**.

```sh
npm run setup   # install server and web dependencies
npm start       # build the Angular app and serve everything on http://localhost:3000
npm test        # typecheck + 30 server tests + 15 Angular tests
```

### Two modes

| Mode | When | What is real |
|---|---|---|
| **Live** | `ANTHROPIC_API_KEY` is set | Claude (`claude-opus-5-5` by default, change with `ATF_MODEL`) decides every step. Any spec works. |
| **Offline demo** | no key, or `ATF_MODE=scripted` | The agent's *moves* are a recorded script for the two presets. The first implementation is deliberately wrong. The loop, gate and test runs are all **real**, so the demo really goes red → fix → green. |

For development with live reload, run `npm run dev:server` and `npm run dev:web` in two terminals. The Angular dev server proxies `/api` to port 3000.

## Project layout

```
shared/contract.ts        Spec, presets and the RunEvent union, imported by server and web
server/src/agent/         loop.ts (rules + tools), claude.ts, scripted.ts, presets.ts
server/src/sandbox/       gate.ts (static checks), runner.ts (node --test in a temp dir)
server/src/               http.ts (API + SSE + static files), runs.ts (event store), spec.ts
web/src/app/              spec-form/, run-view/, run.service.ts, run-state.ts (reducer)
.github/workflows/ci.yml  typecheck, tests and build on every push
```

## Design decisions and trade-offs

- **A hand-written agent loop, not an agent framework.** The loop is about 200 lines, and every rule is visible and unit-tested. The SDK's tool runner would hide the exact points where the rules apply.
- **Providers behind one interface.** `ModelProvider.nextTurn()` is the only thing that talks to a model. The loop is tested with a scripted provider and a fake test runner, so there are no network calls in tests.
- **Strict tool schemas** (`strict: true`, `additionalProperties: false`). The loop still checks inputs, because they come from a model.
- **The model's raw content goes back into history unchanged.** That's needed so thinking blocks stay valid across turns.
- **Server-side refusal fallback** (`fallbacks: "default"`). If a safety classifier declines, the API retries on a fallback model.
- **SSE instead of WebSockets.** The stream is one-way (server to browser), SSE reconnects by itself, and it's plain HTTP. The server keeps every event of a run, so a late or reconnecting client gets the full history.
- **One typed contract** (`shared/contract.ts`). Changing an event shape breaks the build on both sides, instead of breaking the UI silently at runtime.
- **Zoneless Angular with signals.** State is a signal updated by a pure reducer. Components use `input()`/`output()` and the new control flow. The spec editor uses reactive forms with a `FormArray` for criteria and a custom validator.

## Known limits

- **The sandbox is not a security boundary.** The regex gate stops obvious mistakes, not a determined attacker. A real deployment would run tests in a container or microVM with no network, CPU/memory limits and a read-only filesystem.
- Runs are kept in memory and lost on restart.
- One function per run. A real factory would work on files in a repo and open a pull request.
- No LLM-based code review yet. The review step is the static gate plus the frozen tests.
- Live mode is covered by unit tests with a fake client. The offline mode is what CI and the demo exercise end to end.

## Built with

Angular 22 (scaffolded with the Angular CLI), Node 24, TypeScript 6, the Anthropic TypeScript SDK, Node's built-in test runner, and Vitest for the Angular tests.
