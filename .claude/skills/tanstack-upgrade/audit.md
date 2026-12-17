# TanStack audit, 17 December 2026

The audit of the upgrade that moved twelve `@tanstack` packages, once TanStack/ai#2472 shipped: `ai` went from 1.13.1 to 1.15.0, past the 1.14.0 that never reached npm. The next run starts from here: each **keep**, each patch and each upstream gap faces its release again.

## Pins

| Package | Pin before | Pin now |
| --- | --- | --- |
| `@tanstack/ai` | 1.13.1 | 1.15.0 |
| `@tanstack/ai-anthropic` | 1.3.1 | 1.4.1 |
| `@tanstack/ai-compaction` | 1.1.0 | 1.1.2 |
| `@tanstack/ai-harness` | 0.8.0 | 0.9.0 |
| `@tanstack/ai-harness-cli` | 0.1.7 | 0.1.8 |
| `@tanstack/ai-mcp` | 1.4.0 | 1.5.0 |
| `@tanstack/ai-openai` | 1.3.0 | 1.5.0 |
| `@tanstack/ai-sandbox` | 1.7.2 | 1.7.3 |
| `@tanstack/ai-skills` | 1.0.7 | 1.0.8 |
| `@tanstack/charts` | 1.5.0 | 1.5.1 |
| `@tanstack/db`, `@tanstack/react-db` | 1.0.0-rc.1.8 | 1.0.0-rc.1.10 |

Unchanged, already the latest: `ai-persistence` 1.2.0, `ai-sandbox-docker` 1.1.1, `ai-sandbox-local-process` 1.0.1, `pacer` 0.23.1, `eslint-plugin-query` and `react-query` 5.108.7, `eslint-plugin-router` 1.163.0, `react-router` 1.171.0, `react-start` 1.170.1, `react-store` 0.11.4, `store` 0.11.3, `react-table` 9.3.1, the MCP SDK 2.5.0, and at the workspace root `intent` 0.5.7 and `ai-typesafe` 1.1.0.

`ai` 1.14.0 and `ai-harness` 0.8.1 never reached npm: their changelog entries ship in 1.15.0 and 0.9.0. GitHub releases of TanStack/ai still stop at 20 November 2026: the window comes from npm and the changelogs on `main`.

`pnpm peers check`: no new line. The `@tanstack/ai ^1.14.0` line of `@tanstack/openai-base` under `host` is gone; the `typescript <6.1` line of `@typescript-eslint/*` and the `vitest ^4` lines of `ai-persistence`, `ai-sandbox` and `ai-skills` were there before.

## Traps seen this run

- **A second copy of `@tanstack/ai-utils`.** `ai` 1.15 takes `ai-utils ^1.2.0`, while `ai-persistence`, `ai-typesafe` and `ai-sandbox-local-process` kept 1.1.0 in both lockfiles. `pnpm dedupe` at the root, and `pnpm dedupe --lockfile-only` in Workcell, which needs no install of its own. The two other doubles of the root lockfile (`pacer` 0.22 under `react-pacer`, `devtools-event-client`) were there before and sit outside the catalog.
- **`npm view` fails inside the repositories** with `EBADDEVENGINES`: run npm from `/tmp`.
- **A closed upstream issue is not a whole fix.** TanStack/ai#2498 closed with #2535, which fixed its first ask only. Read the merged pull request against each ask of the issue before a patch goes.

## The patches

- `@tanstack/ai`: **retired.** Its `.d.ts` paths shipped in #2339 (TanStack/ai#2173), and its runtime part in #2499 as `LazyToolManager.rescan()`, called at the same place after the `init` `onConfig` (TanStack/ai#2490).
- `@tanstack/ai-harness`: the `.d.ts` paths shipped in #2339. Kept: `onReleased` when offers land during a release (draft 29); `createdAt` on a user message; `createdAt`, `updatedAt`, `operationId` on each view message, and the user message of `harness.input.accepted` (draft 22); `lazyToolsConfig` (draft 26). The runtime hunks applied clean.
- `@tanstack/ai-mcp`: `tool_<name>` answers with the output of its tool and keeps its `metadata` and `outputSchema` since #2535 (`toolOutputOf`, `toCallToolResult`), so `toolResultOf`, `toolCallResultOf` and `parsedContent` left the patch. Upstream drops the media of the turn from a `tool_<name>` answer, which no Workcell tool makes. Kept, as draft 44 (TanStack/ai#2555): `instructions` and `extensions` on `createHarnessMcpServer` and `createMCPServer`, `threadId` as a function of the user, and the annotations of the built-in tools. `mcp-surface.json` did not change.
- `@tanstack/ai-sandbox`: setup steps through `onStep`, the signal, a loud clone failure, the clone `filter` (draft 23). Applied clean; 1.7.3 changed a skill only.
- `@tanstack/ai-skills`: the `sources` option (draft 24). Applied clean; 1.0.8 fixed the Vite catalog plugin only.

## Release digest

- `ai` 1.15 #2414: `onSubagentUsage` on chat middleware, once per child with its summed `usage`, its `name` and its `subagentRunId`, and no model. Touches `core/workers/{worker-activity, subagent}.ts`, `core/budget/budget.ts`, `core/telemetry/worker-telemetry.ts`.
- `ai` 1.15 #2499: `rescan()` restores lazy tools that an `init` middleware loads. Retires the ai patch.
- `ai` 1.15 #2429: `otelMiddleware` makes its span active while a server tool runs and while the model streams; background subagents run under `ROOT_CONTEXT`; `maxContentLength`; GenAI attribute names (`gen_ai.provider.name`, `gen_ai.conversation.id`, `gen_ai.tool.call.arguments`). Touches `core/telemetry/worker-telemetry.ts` and unblocks the MCP SDK `openTelemetry` option (draft 36).
- `ai` 1.15 #2339: `.d.ts` imports name their index files. Retires the `.d.ts` hunks of two patches.
- `ai` 1.15 #2510: an abort during the tool phase no longer ends on an approval interrupt. #2427: a server tool `outputSchema` that JSON Schema cannot describe no longer throws. #2494: an optional enum made nullable lists `null`. #2506: `contentGuardMiddleware` strips cumulative content. #2456: lazy parse of streamed tool arguments. Nothing of ours to change.
- `ai` 1.15: generative UI (`genUI`, `ai-a2ui`, `ai-standard-ui`, #1927), `chat({ mcp })` `attachResources`, `prompts`, `maxTools` and OAuth redirect helpers (#2241), `protocolVersion` on AG-UI requests (#1934), transcription `wrapFetch` (#2511). Workcell runs no `chat({ mcp })` and no generative UI.
- `ai` 1.14 (in 1.15): #2301 thrown errors keep `retryAfterMs` and `status`; #2422 sequential tools wait for a paused call; #2423 a mid-run `MESSAGES_SNAPSHOT`; #2342 strict `z.record()` for OpenAI.
- `ai-harness` 0.9 #2333: `host.open({ secrets })`, `session.addSecrets` and `ctx.session.addSecrets`, `removeSecrets`. Touches `core/workers/harness.ts` (`requireRedactedSecrets`) and `core/workers/worker-sandbox.ts`.
- `ai-harness` 0.9 #2332: `workspace.bind` runs an approved outside path (TanStack/ai#2236). #2358: a session that `resumePending` opens for a command closes once it ends (TanStack/ai#2356). Workcell carried no workaround for either.
- `ai-harness` 0.9 #2315: `toolCallId` on a `step.ask` question. `console/lib/questions.ts` rebuilds no question id.
- `ai-harness` 0.9 #2444: `SessionViewSource` reads take `{ signal }`, and `dispose()` aborts them. Touches `console/lib/harness.ts`.
- `ai-harness` 0.9: #2386 `afterRemove` workspace hook; #2447 a late steer continues on the same `runId`; #2438 `activeOperations` on a host that does not own the thread; #2435 terminal events when recovery settles; #2428 turn overrides kept across an interrupt; #2513 cheaper log loads.
- `ai-harness` 0.8.1 (in 0.9): #2374 a cancelled turn ends `RUN_FINISHED cancelled`; #2378 `host.close()` waits for running releases; #2418 an input id runs once across two hosts; #2420 `host.events()` no longer stays running; #2416 approval after compaction keeps the transcript; #2381 the `continueCutOff` note is synthetic; #2385 `projectInstructions()` on writes; #2373 snapshot bytes count across opens; #2382 `title()` keeps a rename; #2434 HTTP 500 on server faults.
- `ai-mcp` 1.5 #2535: `tool_<name>` answers with the tool output. #2241: OAuth redirect helpers. 1.4.1 #2424: a spec 2025 session waits for the GET stream before `requestInput` or `sample`; #2334 the CLI starts again.
- `ai-anthropic` 1.4: #2394 `reasoning: 'off'` on Sonnet 5.5; #2380 assistant content parts with tool calls; #2372 union `outputSchema`. 1.4.1 #1308: model metadata carries no prices. `core/budget/pricing.ts` reads the price table of the distribution, never the metadata.
- `ai-openai` 1.4 and 1.5: `openaiCompatibleEmbedding`, `openaiCompatibleImage`, `openaiCompatibleTranscription`, `replayReasoningAs`, `muteMicWhileSpeaking`; no prices in the metadata. Workcell runs no OpenAI-compatible provider.
- `ai-compaction` 1.1.1 #2421: `composeStrategies` runs until a strategy changes the list. 1.1.2 #2337: the checkpoint holds when a middleware sets `providerMessages`; #2326 `debug` on `conversationSummarizer`.
- `ai-sandbox` 1.7.3, `ai-harness-cli` 0.1.8: the `claude-code.synthetic-message` event, dependencies.
- `ai-skills` 1.0.8 #2460: `skillsCatalogPlugin` serves plain JavaScript.
- Skills shipped in the window: `ai-core/middleware` lists `onSubagentUsage`; `ai-mcp` filters resource parts; `ai-sandbox` names `claude-code.synthetic-message`; `ai-core/ag-ui-protocol` adds `protocolVersion`. None changes a way Workcell builds.
- `charts` 1.5.1, `db` and `react-db` rc.1.10: patch releases, no API Workcell calls.

## Verdicts

### Done in this run

- The ai patch, gone; the `.d.ts` hunks of the harness patch, gone; the tool result hunks of the ai-mcp patch, gone.
- Both lockfiles deduped to one `ai-utils`.
- `core/workers/harness.ts`: the `requireRedactedSecrets` middleware read every host secret through `credentials.require` at each `onStart`, only so the session redactor learned the values. A session plugin now hands them to `ctx.session.addSecrets` at each open (#2333), with the workspace secrets and the clone token of every sandbox. A workspace secret alone used to reach the model: a test shows it scrubbed, after a host restart too.
- `core/skills/mcp-skill-source.ts`, `core/events/mcp-event-subscriptions.ts`: the MCP SDK `openTelemetry` option is on, now that #2429 makes the `execute_tool` span active. `host/telemetry/instrumentation.ts` registers `W3CTraceContextPropagator` alone, so `baggage` never leaves the host. The clients of the `mcp()` plugin take no client options and stay untraced until TanStack/ai#2484.
- `console/lib/harness.ts` `createReadOnlySource`: `snapshot` and `transcript` pass their `signal`, so a disposed view stops its reads (#2444). `agentTranscript` of `SessionViewSource` takes no signal.

### keep

- `core/workers/worker-activity.ts` `followSubagents` and `core/workers/subagent.ts` `countChildCall`: `onSubagentUsage` gives the summed usage of a child with no model, and a price table prices per model. Draft 45 (TanStack/ai#2556). `core/budget/budget.ts` counts each child call through `agentMiddleware` to stop mid-run, which a hook at the end of the child cannot do.
- The two bugs of the last audit are fixed in #122: the turn cost counts the subagents (`followSubagents`), and a suspended child records `waiting`.
- `core/telemetry/worker-telemetry.ts`: `otelMiddleware` with its own `attributeEnricher` and `onSpanEnd`; the GenAI names of #2429 come from TanStack, ours add the task and the run.
- `console/lib/{harness, chat-turns, live-turn, questions, workspace-events}.ts`, `session-views.ts`: drafts 22, 38 to 41 stand.
- Every other folder of `packages/*/src` keeps the verdict of the 14 December audit: no API of this window reaches it. `core/budget/pricing.ts` never read model prices, so #1308 touches nothing.

### Options set away from a TanStack default that hold

Unchanged since the last audit, each read again: `agentLoopStrategy: untilABudgetStop`, `interrupts: [budgetStop]`, `lazyToolsConfig: { catalog: 'search' }`, `retryTransientErrors()`, `subagents.background: false`, `durability`, compaction `durable` and `countTokens: 'usage'`, `permissions` `root` and deny rules, `workspaceTools` `outside: 'ask'` (now runs after the approval, #2332), `boundToolOutput()`, `skills({ renderCatalog })`, `replay: 'safe'`, the Pacer options of each service.

## Upstream threads

Every thread of ours on a TanStack repository, read on 17 December. Outside `ai` and `pacer`: TanStack/router#5146 (several `theme-color` tags) is open with no fix, and the console sets none; the `intent` and `query` threads closed long ago.

Fixed this window: TanStack/ai#2173 (#2339), #2236 (#2332), #2237 (#2333), #2356 (#2358), #2490 (#2499), #2498 in part (#2535), and #2472. Open: TanStack/ai#2126, #2127, #2235 (fixed by the open #2542), #2482 to #2489, TanStack/pacer#312, #321. Draft 21 still waits on a check that `sbx secret` serves any host. Drafts 1 to 31 stand, apart from those the fixes above close. Draft 36 is fixed by #2429, released in `ai` 1.15.

Posted this run, after a check on `main` (648722d) and a search for duplicates:

44. Discussion TanStack/ai#2555: the rest of #2498. `createHarnessMcpServer` and `createMCPServer` take `instructions` and `extensions`, `threadId` takes a function of the user, and the built-in tools `chat`, `steer`, `cancel`, `approve`, `reject`, `resolve`, `answer`, `status` carry annotations. Retires the ai-mcp patch.
45. Discussion TanStack/ai#2556: `SubagentUsageInfo` names the model of the child, or one usage per model, so a cost tracker prices a child through `onSubagentUsage`. Retires `followSubagents` and the usage half of `countChildCall`.

## New packages

Since the last run, as 0.0.0 placeholders published 15 December: `ai-cartesia`, `ai-mcp-sandbox`, `ai-sandbox-render`, `ai-tripo`, `ai-zai`. In the repository and unpublished: `ai-a2ui`, `ai-generative-ui`, `ai-standard-ui`. `ai-mcp-sandbox` may run MCP servers in a sandbox, which invariant 1 touches: read it the day it ships, with `ai-secure-mcp`, still 0.0.0. `ai-generative-ui` serves MCP Apps: read it for #138 the day it ships. `ai-cartesia`, `ai-tripo`, `ai-zai`, `ai-sandbox-render`: invariant 4, a project brings its own provider. The verdicts of the last runs on every other package stand.
