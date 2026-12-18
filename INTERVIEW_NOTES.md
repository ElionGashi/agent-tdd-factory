# Interview notes

Questions an interviewer is likely to ask about this project, with short honest answers. Run the project and read the code for each answer before you talk about it.

## Questions

**1. What does it do, in one sentence?**
You give it a function spec with acceptance criteria. An AI agent writes the tests first, then the code, runs the tests and fixes the code until they pass, and an Angular dashboard shows every step live.

**2. Why did you build it?**
To learn Angular properly and to try the "AI software factory" idea: agents taking part in development and testing. I wanted to see what rules an agent needs before you can trust its output.

**3. How do you stop the agent from cheating, e.g. by changing the tests?**
The tests freeze after the first run (`loop.ts`, the `testsFrozen` flag). A `write_tests` call after that is refused with an error the model can read. `finish` is only accepted when the *current* implementation passed the latest run, and writing new code resets that. The gate also requires at least one test per acceptance criterion.

**4. What is the quality gate, and is it secure?**
`gate.ts` checks code before it is saved: allowed imports only, no `eval`/`process`/`fetch`/timers, erasable TypeScript, the right export, enough tests. It is **not** a security boundary, because regex checks can be bypassed. For real use I'd run the tests in a container or microVM with no network and CPU/memory limits. The current runner only has a separate process, a temp directory, an empty environment and a 15 s timeout.

**5. How does the agent loop work?**
It's a manual loop: call the model with 4 tools, execute each tool call, send all results back in one user message, and repeat. It stops on finish, on errors, or when budgets run out (12 turns, 5 test runs). I wrote the loop by hand instead of using a framework so every rule is explicit and testable.

**6. How do you test something that calls an LLM?**
The model sits behind `ModelProvider.nextTurn()`. Tests use a scripted provider (recorded tool calls) and a fake test runner, so the loop's rules are tested without network or cost. The Claude provider is tested with a fake SDK client that checks the request shape. The end-to-end tests run the presets with the *real* test runner: the first implementation really fails and the fix really passes.

**7. Why Server-Sent Events and not WebSockets?**
The data only flows server → browser, SSE is plain HTTP, and the browser reconnects automatically. The server stores all events of a run and replays them to a new subscriber, so a refresh or late connect still shows the whole run.

**8. How is the Angular side structured?**
Angular 22, standalone components, zoneless. `RunService` holds state in signals. `run-state.ts` is a pure reducer from server events to view state, which keeps the logic out of components and easy to unit test. `SpecForm` uses reactive forms with a `FormArray` and a custom validator. Components use `input()`/`output()` and the `@if`/`@for` control flow.

**9. Why share a contract file between server and client?**
`shared/contract.ts` defines the spec and every event type. If I change an event, both the server and the Angular build fail until both sides are updated. It's contract-driven development in a small form.

**10. What did you find hard?**
(Answer honestly from your own experience running it.) Candidates: zoneless change detection (a plain method in the template only re-renders after an event), making the test runner report a load/syntax error as a failure, and making sure the agent can't game "done".

**11. What would you do next?**
- Run the tests in a real sandbox (container, no network).
- Add an LLM reviewer step with a structured verdict, on top of the static gate.
- Work on files in a repo and open a pull request, triggered from CI.
- Persist runs (Postgres) and add cost/latency metrics per run.
- Contract tests for the SSE stream.

**12. How much of this did AI tools write?**
Answer truthfully. A good framing: "I built it with an AI coding agent, which is exactly the workflow this role is about. I designed the rules, reviewed every file, ran and debugged it, and I can explain every part." Then show it.

## Known limits (say these before they ask)

- The sandbox is not secure isolation (see 4).
- Runs are in memory.
- Live mode is tested with a fake client. Without an API key the demo uses recorded agent moves, though the tests run for real.
- One function per run, not a whole codebase.
