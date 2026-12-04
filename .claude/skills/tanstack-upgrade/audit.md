# TanStack audit, December 2026

The audit of the upgrade that moved twelve `@tanstack` packages to their latest release. The next run starts from here: each **keep**, each patch and each upstream gap faces its release again.

## Pins

| Package | Pin before | Pin now |
| --- | --- | --- |
| `@tanstack/ai` | 1.8.0 | 1.11.0 |
| `@tanstack/ai-anthropic` | 1.2.1 | 1.2.4 |
| `@tanstack/ai-harness` | 0.4.0 | 0.6.2 |
| `@tanstack/ai-harness-cli` | 0.1.3 | 0.1.5 |
| `@tanstack/ai-mcp` | 1.3.1 | 1.3.3 |
| `@tanstack/ai-openai` | 1.2.0 | 1.2.1 |
| `@tanstack/ai-persistence` | 1.1.0 | 1.2.0 |
| `@tanstack/ai-sandbox` | 1.5.0 | 1.7.0 |
| `@tanstack/ai-sandbox-docker` | 1.1.0 | 1.1.1 |
| `@tanstack/ai-sandbox-local-process` | 1.0.0 | 1.0.1 |
| `@tanstack/ai-skills` | 1.0.3 | 1.0.5 |
| `@tanstack/react-start` | 1.169.7 | 1.170.0 |

Unchanged: `ai-compaction` 1.1.0, `ai-typesafe` 1.0.0, `intent` 0.5.6, `pacer` 0.23.1, `charts`, `react-query`, `react-router`, `react-store`, `react-table`, the eslint plugins.

GitHub releases of TanStack/ai stop at 20 November 2026: the window after it comes from npm and the changelogs. `pnpm peers check`: no new line (the `vitest ^4.1.10` peer of `ai-skills`, `ai-persistence` and `ai-sandbox` was already unmet).

## The patches

All four came back on the new versions, none covered upstream. Only one hunk needed a hand port: `view/reduce.js`, where the new `withActivity` branch now opens `applyEvent`.

- `@tanstack/ai` and the `.d.ts` part of `@tanstack/ai-harness`: bare directory imports, TanStack/ai#2173, still open. `question.d.ts` gained one more `import('..')` in 0.6.2.
- `@tanstack/ai-harness` runtime: `onReleased` takes a log again when offers land during its release (`releaseIfIdle` still never reads offers; #2270 only gives a wake to a failed write); `createdAt` on a user message; the view gives each message `createdAt`, `updatedAt`, `operationId`, and shows the user message of `harness.input.accepted`.
- `@tanstack/ai-sandbox`: setup steps through `SandboxEnsureContext.onStep`, the signal down to the bootstrap shell and the clone, a clone that fails loudly, and the clone `filter`. Untouched by 1.6 and 1.7.
- `@tanstack/ai-skills`: the `sources` option of the harness plugin.

A trap seen this run: the module cache of Vitest (`node_modules/.vitest-cache`, one at the workspace root and one in Workcell) keeps transformed modules that point at the old store paths after a bump. Clear both before the test run of an upgrade, or the run mixes two copies of the harness and fails with "Two different capabilities are named …", or passes on the old version.

## Release digest

- `ai` 1.10, `ai-harness` 0.6, `ai-persistence` 1.2, `ai-sandbox` 1.7, #2238: typed activities. `defineActivityType`, `context?.emitActivity?.()` in a tool, `ctx.emitActivity()` in a middleware (now required on `ChatMiddlewareContext`). The harness folds them into the session log, the snapshot (version 7) and the view (`state.activities`), live and after a reload. Compaction keeps them, except older `sandbox.status` rows. The custom events `sandbox.starting`, `sandbox.created`, `sandbox.resumed` and `approval-requested` are deprecated. The docs now say persistence drops custom events.
- `ai` 1.10, #2238: rows and custom events a middleware sends in `onFinish` or `onAbort` go out before the last `RUN_FINISHED`, so `onFinish` runs before the harness records a pause.
- `ai` 1.10, #1559: a throw in `onAfterToolCall` is a run error.
- `ai` 1.10: #2274 late tool arguments ignored, #2262 user and system messages kept apart from reasoning, #2260 thinking block order kept (Anthropic 400 after a provider tool), #1967 server-only approvals in `useChat`, #2263 router usage saved, #2220 `runSandboxed()` and `sandboxedChatTool()`.
- `ai` 1.10.1, #2079: strict structured output inside `$defs`; an optional field comes back omitted, not `null`. No `outputSchema` of ours relies on it.
- `ai` 1.11, #2255: `lazyToolsConfig.catalog: 'search'` and `searchLazyTools()`. The harness passes no `lazyToolsConfig`.
- `ai` 1.9, #2148: a tool `context` policy with projection combinators. Nothing in core reads it; `@tanstack/ai-optimize` holds the behaviour and is a 0.0.0 placeholder on npm.
- `ai` 1.9, #2217: 3D and motion renames. Nothing of ours.
- `ai` 1.9, harness 0.5, #2251: durable interrupts: answers committed before the next model call, duplicate resumes guarded, pending `resolve` inputs recovered after a restart, `permissions()` and `question()` answers kept per call and per run.
- harness 0.5: #2145 and #2253 routing (`history`, `handoffTool`, `harnessAgent` as a root agent), #2175 a released log clears its snapshot timer, #2245 a snapshot read on another host says `running`.
- harness 0.6: #2247 client `events()` wakes on an input, #2270 a log that failed a write goes back with a 30 s wake. 0.6.1 #1955: a rejected input stored in one append. 0.6.2 #2285: `handoffTool` may return `undefined`.
- `ai-sandbox` 1.6, #1982: `captureSandboxFiles`, `restoreSandboxFiles`, computer snapshots. 1.7 #2207: `readJournal` poll ends cleanly on abort.
- `ai-sandbox-docker` 1.1.1: published ports on 127.0.0.1. We publish none.
- `ai-sandbox-local-process` 1.0.1: UTF-8 decoded across chunks.
- `ai-skills` 1.0.4, #2215: static catalog keeps frontmatter `metadata`.
- `ai-mcp` 1.3.2, #2221 and #2150: MCP Events on SEP-3415; `webhook-id` is per delivery.
- `ai-anthropic` 1.2.2, #2040: `thinking.block_binding: drop_block` and its beta whenever thinking is on (a compacted history no longer 400s); an `anthropic-beta` header adds to the betas. 1.2.3 #1705: sampling keys dropped where a model refuses them. 1.2.4 #2286: `claude-fable-5-2`.
- `ai-openai` 1.2.1: image models. `react-start` 1.170.0: its Vitest plugin needs vitest 5.1.1.

## Verdicts

### Done in this run

- `core/workers/lifecycle.ts`: **deleted** the pause branch of `onChunk`. Since ai 1.10, `onFinish` runs inside the held run before the harness records the wait (`ai/src/activities/chat/index.ts:1586-1615`, `ai-harness/src/session/turn.ts:1370-1394`). The budget test that saves the changes at a pause and finds them after a restart holds.
- `core/workers/deny-guard.ts`: the reason lookup of `onAfterToolCall` no longer throws. Since #1559 a throw there fails the whole run; a call whose resources cannot be read keeps the plain refusal. A test covers it.
- `core/files/send-files.ts`, `core/budget/budget.ts`, `chat/cards/card-activity.ts`: **re-routed** from custom events to typed activities (`workcell.sent-file`, `workcell.budget-end`, `workcell.card`). They now live in the session log and the snapshot, survive a compaction and a reload, and carry their `operationId`. The readers in `chat/worker-threads` and `chat/orchestrator-threads` read the `ACTIVITY_SNAPSHOT` chunk (`def.is()` refuses a stream chunk, so they compare `activityType`). Core exports `activityContentOf`.
- `core/sandbox/proxied-docker-sandbox.ts`: the handle reports the provider capabilities (no snapshots, no fork), where it inherited `DOCKER_CAPS`.
- Labs: `lifecycle: { snapshot: 'none' }` went back to the default, which resolves to `'none'` for a provider with no snapshots (`ai-sandbox/src/sandbox.ts:245-249`).

### adopt

- `chat/orchestrator-threads` with `core/workcell.ts`: post the answer from a plugin that reads the cards, files and budget end of its turn from `session.snapshot().activities` by `operationId`, then run the orchestrator harness through `host.resumePending`. Carried by #50.
- `core/workers/sandbox-setup.ts` and the console setup steps: keep the steps in plugin state (`ctx.state`), which the log saves and the view sends as `STATE_SNAPSHOT`, so a page opened mid-setup and a host restart see them. Carried by #121. An activity cannot carry them yet: the binder runs in `onTurnStart`, before `chat()`, where nothing can emit one (upstream draft 25).
- `core/workers/worker-activity.ts`: the turn row (phase, command, cost) as an activity, so every host and a reload see it. Low value while one host runs.

### re-route

- `core/sandbox/library-sandbox.ts` and `core/workers/worker-sandbox.ts` liveness: a listed but stopped container counts as live. #51.
- `core/sandbox/proxied-docker-sandbox.ts`: the 6 GiB memory is hard-coded; make it an option.

### not adopted

- `lazyToolsConfig.catalog: 'search'`: the harness cannot pass it (draft 26), and a tool list that changes mid-run costs the prompt cache behind a gateway. Weigh it with Code Mode in #72.
- The tool `context` projection and `ai-optimize`: a placeholder package. Re-route `boundToolOutput()` and the caps of `github/api/github-reader.ts` once it ships.
- `captureSandboxFiles` for the worker changes: it copies a whole folder, the default policy drops `.git`, and it zeroes secret bytes where we refuse to save. The git bundle of the unpushed delta stays.
- Routing, `harnessAgent`, the client approval kinds, the 3D activities, `runSandboxed()`: no Workcell need.
- The new adapter, model and sandbox packages: invariant 4, a project brings its own.

### keep

- `core/workers/lifecycle.ts`, the rest: the Pacer turn queue, the idle timers, `finish_task` as a `durableTool`, `stopOnCancelledAnswers`, `restartToFillTheFreeSlots` (TanStack/pacer#312).
- `core/workers/changes.ts`, `core/store/worker-changes-store.ts`: see captureSandboxFiles above.
- `core/workers/worker-sandbox.ts`: `reattach: bind` recreates a lost sandbox; the onStep patch stays until draft 23.
- `core/workers/deny-guard.ts`: `bypass` allows every call before any rule (`first-party/permissions.ts:333, 787`, draft 1); a `PermissionRule` has no reason (draft 27).
- `core/workers/{permission-rules, person-inputs, person-turn, interventions, worker-reset, workers, worker-view, live-workers, subagent, prebuilds, finish-steps, identity, stop-sandboxes, worker-names, thread-line}.ts`: #2251 and #2245 replace nothing; one host runs, and our input ids stay deduplicated at offer time.
- `core/sandbox/*`: no provider gives a Docker allowlist with credentials added on the host.
- `core/store/*`: `ai-persistence` still ships memory stores and the testkit only.
- `core/session/todo-list.ts`: the todos plugin exports no selector (draft 2).
- `core/budget/*`: the harness budget aborts with no wait for a person, and its pricer is private (drafts 3, 4, 15). Prices live in each lab: `requirePrices` refuses a model with no price.
- `core/host/agent-durability.ts`: `truncatedToolResult` keeps a cut turn going and has no boolean form; `continueCutOff.note` is matched by `joinCutOffAnswer` and the default is not exported (draft 28).
- `core/host/durable-compaction.ts`: the `drop_block` binding needs nothing of ours.
- `core/skills/mcp-skill-source.ts` and the `sources` patch: no upstream MCP skill loading (draft 24).
- `core/orchestrator/starter-only-tools.ts`: a `PermissionRule` has no user check.
- `core/{inputs, prompts, telemetry, feedback, tracker, pull-requests, http, testing}`: no change touches them.
- `chat/*`, `chat-slack/*`: no chat transport in TanStack.
- `chat/worker-threads/worker-waits.ts`: the approval payload is still `{ toolCallId, tool }` (draft 9).
- `console/lib/{chat-turns, live-turn, session-views, harness}.ts`: the view patch holds (draft 22).
- `github/*`, `linear/*`: Octokit and the Linear SDK; `mcp()` takes no `toolFilter` per server (draft 26).
- `host/*`, `evals/*`: no change touches them.

### Non-default options that hold

- Harness: `agentLoopStrategy: untilABudgetStop`, `interrupts: [budgetStop]`, `usage.model` (a cost limit); `retryTransientErrors()` (a bounded run); `durability`, `continueCutOff`, compaction `durable`, `countTokens: 'usage'` (a host restart); `truncatedToolResult`, compaction `details` (the worker task); `keepRecentTokens` 20k (a cost limit); `subagents.background: false` (a bounded run).
- Permissions: `root`, deny rules, `outside: 'ask'`, modes `acceptEdits` and `plan` (the sandbox boundary); `WEB_FETCH_RULE` (the worker task).
- Sandbox: internal network, DNS, no host gateway, `snapshots` and `fork` off in the provider (the sandbox boundary); `depth: 'full'` and `filter: 'blob:none'` (the worker task); `sandboxWorkspaceBackend({ owned: true })`.
- `replay: 'safe'` on reads and on the idempotent resolve (a host restart).
- `observability.tracer`: invariant 6.

## Upstream threads

Open: TanStack/ai#2126, #2127, #2173, #2235, #2236, #2237, TanStack/pacer#312. Draft 21 still waits on a check that `sbx secret` serves any host.

Drafts 1 to 20 from the earlier runs stand, each read again in today's source. New this run, waiting for the go:

22. `view: give each ViewMessage createdAt, updatedAt and operationId, and show the user message of harness.input.accepted` (`view/types.ts:68-86`, `view/reduce.ts:715, 1118-1125`). Retires the view part of the harness patch.
23. `defineSandbox: report each setup step (create, clone, each setup group) through SandboxEnsureContext, pass the signal to the bootstrap shell, and take a clone filter` (`sandbox.ts:305`, `bootstrap.ts:37, 81, 111, 165`). Folds draft 12. Retires the sandbox patch.
24. `skills(): accept more skill sources, such as a server` (`ai-skills/src/harness.ts`). Retires the skills patch.
25. `Let a plugin send an activity outside a chat run: onTurnStart and a workspace binder` (`coding/workspace.ts:1100-1106`, `types.ts:575, 657-692`, `session/base.ts:1106-1114`).
26. `harness: a lazyToolsConfig option, and mcp() lazy and toolFilter per server` (`session/turn.ts:1213-1290`, `ai-mcp/src/harness-plugin.ts:21-58, 215-223`).
27. `PermissionRule: a reason that the model gets when a deny rule refuses a call` (`first-party/permissions.ts:24-35, 805`).
28. `Export CUT_OFF_NOTE and TRUNCATED_TOOL_RESULT, and accept truncatedToolResult: true` (`resume.ts:21-26`).
29. `A log released while an offer lands is never taken again` (`log.ts` `releaseIfIdle`, `host.ts`). Retires the `onReleased` part of the harness patch.
30. A comment on TanStack/ai#2127: #2148 is the per-tool seam; ask for an `ai-optimize` release.
31. `Export the pricing meta of each adapter, or fill TokenUsage.cost from it` (`ai-anthropic/src/model-meta.ts:646-654`). Folds into draft 3.

`createHarnessMcpServer` in `ai-mcp` 1.3.3 still drops the tool `metadata`, the `outputSchema` and the server `instructions` (#38).

## New packages

Since the last run: `ai-optimize` (0.0.0 placeholder), and in the repository but unpublished `ai-mcp-sandbox`, `ai-cartesia`, `ai-tripo`, `ai-zai`. The verdicts of the last run on every other package stand: harness adapters that run another agent (invariant 2), model and media adapters and sandbox providers (invariant 4), Code Mode and isolates (invariant 1, weighed in #72), memory (lessons live in files), computer use, durable streams, client and UI bindings.
