# TanStack audit, 14 December 2026

The audit of the upgrade that moved fourteen `@tanstack` packages, together with the MCP SDK 2.5 bump of Workcell #154. The next run starts from here: each **keep**, each patch and each upstream gap faces its release again.

## Pins

| Package | Pin before | Pin now |
| --- | --- | --- |
| `@tanstack/ai` | 1.11.0 | 1.13.1 |
| `@tanstack/ai-anthropic` | 1.2.4 | 1.3.1 |
| `@tanstack/ai-harness` | 0.6.2 | 0.8.0 |
| `@tanstack/ai-harness-cli` | 0.1.5 | 0.1.7 |
| `@tanstack/ai-mcp` | 1.3.3 | 1.4.0 |
| `@tanstack/ai-openai` | 1.2.1 | 1.3.0 |
| `@tanstack/ai-sandbox` | 1.7.0 | 1.7.2 |
| `@tanstack/ai-skills` | 1.0.5 | 1.0.7 |
| `@tanstack/eslint-plugin-query` | 5.108.4 | 5.108.7 |
| `@tanstack/eslint-plugin-router` | 1.162.0 | 1.163.0 |
| `@tanstack/react-query` | 5.108.4 | 5.108.7 |
| `@tanstack/react-router` | 1.170.46 | 1.171.0 |
| `@tanstack/react-start` | 1.170.0 | 1.170.1 |
| `@modelcontextprotocol/client`, `/server` | 2.4.0 | 2.5.0 |
| Workspace root: `@tanstack/intent` | 0.5.6 | 0.5.7 |
| Workspace root: `@tanstack/ai-typesafe` | 1.0.0 | 1.1.0 |

Unchanged: `ai-compaction` 1.1.0, `ai-persistence` 1.2.0, `ai-sandbox-docker` 1.1.1, `ai-sandbox-local-process` 1.0.1, `pacer` 0.23.1, `charts`, `react-store`, `react-table`.

**Not the latest on npm, on purpose.** `ai-mcp` 1.4.1, `ai-anthropic` 1.4.0 and `ai-compaction` 1.1.1 (published 11 December) need `@tanstack/ai@^1.14.0` and `ai-harness@^0.8.1`, which never reached npm: TanStack/ai#2472, open. The next run takes them, with ai 1.14 and harness 0.8.1, as soon as they install. Their changelog entries are in the digest below, marked **next**.

GitHub releases of TanStack/ai still stop at 20 November 2026: the window comes from npm and the changelogs on `main`. `pnpm peers check`: no new line, and the old `vitest ^4` peer line is gone. The only line left (`typescript <6.1` of `@typescript-eslint/*`, through the eslint plugins of `@viclafouch/oxc-config`) was there before.

## Traps seen this run

- **A second copy of the MCP SDK at the workspace root.** After the bump, the root lockfile kept `@modelcontextprotocol/client` and `/server` 2.4.0 under `ai-mcp` and `ai-sandbox`, whose `^2.0.0` range let pnpm keep the old version. Workcell's own lockfile was clean. The tests passed on the old copy. `pnpm dedupe --check` at the root shows it; `pnpm dedupe` fixed it, touching only the SDK. Run it on every bump of a package that other packages take in a wide range.
- **`npm view` fails inside the repositories** with `EBADDEVENGINES` when the shell's Node.js is older than `devEngines`. Run npm from `/tmp`.
- The module cache of Vitest (both `.vitest-cache` folders) still needs clearing before the test run of an upgrade; the root `postinstall` does it.

## The patches

All four came back on the new versions with no hand port (`patch -p1` applied each one clean), none covered upstream.

- `@tanstack/ai`: the `.d.ts` bare directory imports (TanStack/ai#2173, still open), and a runtime part that rediscovers the lazy tools of a history that a middleware loads in `onConfig` (draft 32). The last audit missed this part: Workcell #142 adopted `lazyToolsConfig: { catalog: 'search' }` for the MCP tools, with this hunk and the `lazyToolsConfig` hunk of the harness patch (draft 26).
- `@tanstack/ai-harness`: the `.d.ts` paths; `onReleased` when offers land during a release (draft 29); `createdAt` on a user message; `createdAt`, `updatedAt`, `operationId` on each view message, and the user message of `harness.input.accepted` (draft 22); `lazyToolsConfig` (draft 26). 0.7 added `resultMetadata` to the view, which retires none of it.
- `@tanstack/ai-sandbox`: setup steps through `onStep`, the signal, a loud clone failure, the clone `filter` (draft 23). 1.7.1 and 1.7.2 changed dependencies only.
- `@tanstack/ai-skills`: the `sources` option (draft 24). 1.0.6 and 1.0.7 changed dependencies only.

## Release digest

- `ai` 1.12 #2254: `defaultModelOptions` on every first-party adapter, merged one level deep under each call's `modelOptions`. Workcell sets no `modelOptions` anywhere.
- `ai` 1.12 #2242: `offOnlyOptions`; Opus 5 and 5.5 refuse `temperature`, `top_p`, `top_k`; OpenAI reasoning models take them only with `reasoning: 'off'`. Workcell sends none of them.
- `ai` 1.12 #2300: `chat({ stream: false }).text` leaves out the text of a subagent that a tool started. Nothing of ours relied on it.
- `ai` 1.12: #2308 `StreamProcessor` memory, #2352 one encrypted reasoning value per message, #2239 realtime relay, #2179 streamed transcription.
- `ai` 1.13 #2375: a tool reads the `_meta` of the request that called it as `ctx.meta`; `createMCPServer` fills it from `tools/call`, `createMCPClient({ server }).callTool` takes `{ meta }`, `chat()` does not set it.
- `ai` 1.13.1 #2391: the usage of a subagent whose `run` returns a plain value reaches the parent. Ours returns a stream, which already counted; the budget counts each call through `onUsage`. No double count.
- `ai-harness` 0.7 #2259: `resultMetadata` on view tool calls. No tool of Workcell or of the harness sets it yet (draft 41).
- `ai-harness` 0.8 #1898: `session.seed({ messages })` for an empty thread. 0.8: `host.sessions.fork({ before })` through `forkInto`, revert and fork pick the last message of a shared id.
- `ai-mcp` 1.3.4 #2309: `createMCPServer` parses a tool's own `inputSchema` first. 1.4.0: `ctx.meta`. `createMCPClient` passes `clientOptions` to the SDK `Client`; the `mcp()` plugin does not (draft 35).
- `ai-anthropic` 1.3: `defaultModelOptions`, tool `input_schema` keeps top-level keywords, text documents sent as plain text, 1.3.1 a charset check.
- `ai-openai` 1.3: `defaultModelOptions`, GPT-Live, reasoning levels of `gpt-6.1-terra`.
- `react-router` 1.171: `useRouteContext` takes `structuralSharing`; `preloadIntentProximity` removed. The console uses neither.
- `eslint-plugin-router` 1.163: `no-unselected-router-state`, and the type-aware `prefer-structural-sharing`, which does nothing under oxlint (its plugins get an empty `parserServices`).
- MCP SDK 2.5: `logger` on `Client`, `McpServer`, `createMcpHandler` and the OAuth providers; `openTelemetry: true` (spans, histograms, W3C trace context in `_meta`, SEP-414), off by default, with `@opentelemetry/api ~1.9` as a new dependency beside our 1.10; experimental `extensions` and `Protocol.use`; typed `outputSchema` results; a JSON text block for `structuredContent` with no `content`.
- **Next** (1.14 / 0.8.1 / 1.4.1, blocked by #2472): harness #2374 a cancelled turn ends `RUN_FINISHED cancelled`, #2378 `host.close()` waits for running releases, #2418 an input id runs once across two hosts, #2420 `host.events()` running-for-good, #2416 approval after compaction, #2381 the `continueCutOff` note marked synthetic, #2385 `projectInstructions()` on writes; ai #2301 errors keep `retryAfterMs` and `status`, #2422 sequential tools wait for a paused call; ai-mcp #2424 a spec 2025 session waits for the GET stream; ai-anthropic #2394 `reasoning: 'off'` on Sonnet 5.5, #2372 union `outputSchema`; ai-compaction #2421.

## Verdicts

### Done in this run

- **#154, the SDK logger.** `toSdkLogger` beside `toTanStackLogger` in `core/host/tanstack-logger.ts`. The skill source `Client` and the event subscriptions (`createMCPClient` `clientOptions`) take it; the events logger is now a full `LeveledLog`. A test drives a real SDK `Client` against a server with no tools and finds the diagnostic in the host log, never on the console.
- **#154, `openTelemetry` stays off.** `otelMiddleware` already writes an `execute_tool` span per call, MCP tools included, but never makes it the active context while the tool runs (`ai/src/middlewares/otel.ts:931-935`): an SDK span would land in a separate trace, and its `traceparent` would not point at the tool span (draft 36). The NodeSDK of the host registers trace context and baggage (`sdk-node/dist/utils.mjs:120-131`); the day it turns on, the host registers `W3CTraceContextPropagator` alone.
- **#154, the `mcp()` clients.** A patch to `ai-mcp` was written and dropped: `ai-mcp` lists tools with a raw `tools/list` request, so a server on the 2026 spec (Linear, GitHub) gives the SDK nothing to log on that path, and a patch would be a loan for spec 2025 servers only. Draft 35 carries it upstream.
- Root lockfile deduped to one MCP SDK copy.

### adopt

- `chat/orchestrator-threads`, with #50: `session.seed` the Slack history from before the first mention into the orchestrator thread (`chat/console/chat-thread-contexts.ts` already pages it). Weigh prompt injection, and `host.sessions.eraseUser`, which does not erase seeded messages.
- `console/router.tsx`, a small fix with no issue: `defaultStructuralSharing: true`; every `select` returns plain JSON.
- `console/lib/numbers.ts`, `numbers/outcomes-per-week-chart.tsx`, a small fix with no issue: Charts `binTimeX` with a Monday interval replaces the week grouping; check the empty outcomes in the legend.
- `core/workers/worker-activity.ts`: the turn row as a typed activity, and the setup steps in plugin state, then an activity row: #122.
- `@viclafouch/oxc-config` (outside Workcell): `@tanstack/router/no-unselected-router-state` as `error` in `configs/tanstack-start.ts`. Skip `prefer-structural-sharing` under oxlint.

### re-route

- `console/queries/host-status.ts`, in #122: the connection status is a fake query written with `setQueryData`; an atom in the router context fits the "Store for live state" rule.
- `console/queries/{tickets,pull-requests}.ts`, `use-worker-ticket.ts`, `work-chips.tsx`, `pull-request-line.tsx`, a small fix with no issue: `skipToken` in place of a `''` key plus `enabled`.
- `console/routes/_app/numbers.tsx`, a small fix with no issue: `validateSearch` with `z.object({ period: z.enum(PERIODS).catch('30d') })`.
- `core/sandbox/library-sandbox.ts`, `worker-sandbox.ts`: a listed but stopped container counts as live, and `core/sandbox/sandbox-container.ts` hard-codes the 6 GiB memory: both in #129.

### Bugs found, both in #122

- `core/workers/worker-activity.ts:149-156`: the turn cost counts `onUsage` in `middleware` only; a child chat runs `agentMiddleware`, so the console's turn cost leaves out the subagents while the budget counts them.
- `core/workers/subagent.ts:63-66`: every `SUBAGENT_FINISHED` is recorded `finished`, `outcome: suspended` included (`ai/src/activities/chat/agents/spawn.ts:880-893`); a child stopped on an approval closes early, and its resume opens an entry with an empty task.
Watched, no issue:

- `chat/orchestrator-threads/orchestrator-threads.ts:221` posts each `TEXT_MESSAGE_CONTENT` with no `subagentRunId` filter: safe while the orchestrator has no subagents.

### Non-default options to settle, a small fix with no issue

- `skills({ renderCatalog })` replaces `shortCatalog` (`ai-skills/src/harness.ts:312, 340`): it shows each skill description in full, as a coding agent does, since the first sentence often says what a skill does and only the next one when to use it. The worker task holds it.
- `card-tool.ts:81` `lifetime: 'host'` (default `'session'`): none of the five reasons.
- `github-server.ts:336-337`, `linear-tools.ts:174-175`: `allow` always equals `tools`, so the unruled-write rule never fires for these hands.

### keep

- `core/budget/*`: the harness budget never waits for a person, its pricer is private, compaction summaries stay out of session usage (drafts 3, 4, 15, 31, 33).
- `core/workers/*`: no API in the window touches them. `lifecycle.ts` (TanStack/pacer#312), `harness.ts` (drafts 26, 32), `deny-guard.ts` and `permission-rules.ts` (drafts 1, 27), `worker-sandbox.ts` (draft 23).
- `core/session/todo-list.ts` (draft 2), `session/activities.ts` (draft 34), `session/metadata.ts`.
- `core/host/agent-durability.ts` (draft 28), `durable-compaction.ts` (draft 33), `mcp-server-log.ts` (could type-check against the exported `McpServerStatus`).
- `core/sandbox/*`: no provider adds credentials on the host. `core/store/*`: `ai-persistence` still ships memory stores and testkits only. `core/skills/*`: no skills client extension in SDK 2.5, `sources` patch (draft 24).
- `core/{orchestrator, inputs, prompts, feedback, tracker, pull-requests, http, telemetry, testing, files}`, `core/workcell.ts`.
- `chat/*`, `chat-slack/*`: no chat transport in TanStack; `worker-waits.ts` (draft 9).
- `host/*`: no `modelOptions` to move into `defaultModelOptions`; `http-layer.ts` builds no `McpServer`.
- `console/lib/{harness, chat-turns, live-turn, questions, workspace-events}.ts` (drafts 22, 38–41); `session-views.ts`, `use-session-view.ts`, `use-workspace-activity.ts`, `plan-step.tsx`; the Pierre modules (TanStack has no diff renderer); `server/*`, `start.ts`, `server.ts`; display components.
- `github/*`, `linear/*`: Octokit and the Linear SDK. `linear-auth.ts`: the SDK `ClientCredentialsProvider` cannot replace it, since Linear's MCP server advertises `mcp.linear.app`, whose grants have no `client_credentials`. `github/api/github-reader.ts` no longer holds `boundToolOutput()`; it moved to `core/workers/harness.ts`.
- `evals/*`: on `decide()` and `boolean()`; no `modelOptions` passed, so TypeSafe 1.1 sends the same request.

### Options set away from a TanStack default that hold

- Harness: `agentLoopStrategy: untilABudgetStop`, `interrupts: [budgetStop]`, `usage.model`, `keepRecentTokens` 20k, `maxTokens` 160k, `lazyToolsConfig: { catalog: 'search' }` (a cost limit); `retryTransientErrors()`, `subagents.background: false`, child `maxIterations(50)` (a bounded run); `durability`, compaction `durable`, `countTokens: 'usage'`, `host.close({ recoverable: true })` (a host restart); `truncatedToolResult`, compaction `details` (the worker task).
- Permissions: `root`, deny rules, `outside: 'ask'`, `acceptEdits` and `plan`, `needsApproval` (the sandbox boundary); `WEB_FETCH_RULE` (the worker task); `permissionMode: 'bypass'` in the eval trials, on core's deny guard.
- Sandbox: internal network, no snapshots, no fork (the sandbox boundary); `depth: 'full'`, `filter: 'blob:none'` (the worker task).
- `replay: 'safe'` on reads (a host restart). Pacer options in `linear-api.ts`, `slack-platform.ts`, `chat-surface.ts`, `wait-until-ready.ts`, `export-failures.ts`: service rate budgets and bounded retries.

## Upstream threads

Open: TanStack/ai#2126, #2127, #2173, #2235, #2236, #2237, #2356, TanStack/pacer#312. Watched, not ours: TanStack/ai#2472 (the missing ai 1.14.0). Draft 21 still waits on a check that `sbx secret` serves any host.

Drafts 1 to 31 stand, each read again in today's source. New this run, waiting for the go:

32. `chat(): discover the lazy tools of a history that a middleware loads in onConfig` (`ai/src/activities/chat/tools/lazy-tool-manager.ts:72`, `chat/index.ts` `runOnConfig`). Retires the runtime part of the ai patch.
33. `Count the summary calls of withCompaction in the session usage` (`ai-compaction/src/summarizer.ts:175-194`, `ai-harness/src/usage.ts:20-27`). Retires `summaryUsd`, `summaryCalls` and `SummaryMiddleware`.
34. `defineActivityType().is(): accept an ACTIVITY_SNAPSHOT chunk` (`ai/src/activity-types.ts:133-139`). Retires `core/session/activities.ts`.
35. `mcp(): give each server's SDK Client the host logger, and accept clientOptions per server` (`ai-mcp/src/harness-plugin.ts:21-56, 298, 355, 600-602`, `connector.ts:341`). Folds into draft 26. Finishes #154 for the hands.
36. `otelMiddleware: run each tool inside the context of its execute_tool span` (`ai/src/middlewares/otel.ts:931-935`; needs a hook that wraps `execute`). Unblocks the SDK `openTelemetry` option.
37. `MCP events: find a stored subscription by name, arguments and delivery URL before subscribing` (`ai-mcp/src/events/direct.ts`). Retires `storedSubscriptionOf` in `core/events/mcp-event-subscriptions.ts`.
38. `client.hostEvents(): reconnect and report onConnection like events()` (`ai-harness/src/client.ts:361-369, 990-1020`). Retires the fetch wrapper of `console/lib/harness.ts` and the retry of `host-status.ts`.
39. `view: accept a read-only source with no input members, and a describe that opens no session` (`ai-harness/src/view/index.ts:182-213`, `http.ts:543`).
40. `Export the events of the coding plugin from a browser-safe entry` (`first-party/coding/events.ts`). Retires `console/lib/workspace-events.ts:7-21`.
41. `question(): set the picked answers as result metadata` (`first-party/question.ts:283-290`). The console then reads `part.resultMetadata` instead of parsing text.
42. `createMCPServer: take a logger for its McpServer and createMcpHandler` (`ai-mcp/src/server/create-server.ts:302, 491`). Low: test fakes only, until #38.
43. TanStack/pacer: `AsyncRetryer with throwOnError: 'last' returns undefined when maxAttempts drops mid-run, and the JSDoc of throwOnError: true contradicts the code` (`pacer/dist/async-retryer.js:243-244, 314`, `async-retryer.d.ts:180-183`).

## New packages

Since the last run: `ai-isolate-process` (8 December), and in the repository but unpublished `ai-sandbox-render`; `ai-secure-mcp`, `ai-vercel-compat` and `ai-isolate` (20 November) were missed last run. `ai-secure-mcp` is a 0.0.0 placeholder: read it the day it ships, as it may hold the MCP credential proxy of invariant 1. `ai-isolate*`: invariant 1, weighed in #72. `ai-vercel-compat`, `ai-sandbox-render`: invariant 4, a project brings its own. The verdicts of the last runs on every other package stand.
