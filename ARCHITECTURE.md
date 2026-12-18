# Architecture

The path of one task through the code, from the ticket to the merge. Read it top to bottom, and open a link when you want the detail.

## Two kinds of agent

- **The orchestrator** is the agent people talk to. It answers on the code and the work, starts the workers and follows them. It reads the code in a sandbox of its own, and changes nothing.
- **A worker** takes one task to a merged pull request, in its own sandbox.

Both run on the same agent loop, [the TanStack AI harness](https://tanstack.com/ai/latest/docs/harness/overview), inside one process: **the host**. Every file and every command of an agent runs in a sandbox, never on the host.

## The packages

```mermaid
flowchart TD
  distribution["Your project"] --> core
  distribution --> host
  distribution --> sandbox-docker
  distribution --> github & linear & chat-slack
  distribution --> postgres & egress
  chat-slack --> chat --> core & postgres
  github --> core & egress
  linear --> core
  host --> console --> core
  host --> core & postgres
  sandbox-docker --> core & egress
  core --> postgres
```

| Package | Its one job |
| -- | -- |
| [`core`](packages/core/src) | The agents: the orchestrator, the workers, the budget, the skills, the MCP server |
| [`postgres`](packages/postgres/src) | What the host remembers: the sessions, the saved changes, the events |
| [`egress`](packages/egress/src) | What may leave a sandbox, and the proxy that holds each token outside it |
| [`sandbox-docker`](packages/sandbox-docker/src) | The closed box: a locked Docker container, and the prebuilt image of a repository |
| [`github`](packages/github/src), [`linear`](packages/linear/src) | One integration each: its tickets, its webhook, the rules of its MCP server |
| [`chat`](packages/chat/src), [`chat-slack`](packages/chat-slack/src) | The threads of the agents on any chat, and what Slack adds |
| [`console`](packages/console/src) | The read-only page that shows the work |
| [`host`](packages/host/src) | The process on a machine: HTTP, logs, secrets, traces, the login service |
| [`evals`](packages/evals/src) | The tasks a worker got wrong, run again and graded |

A project opens all of it with one call, [`openWorkcell`](packages/core/src/workcell/open-workcell.ts), and [its options](packages/core/src/workcell/options.ts) read like this page: `workers`, `orchestrator`, `sandboxes`, `store`, `models`.

## The path of a task

1. **A trigger arrives.** A service calls the host when a label lands. [The bridge](packages/core/src/events/webhook-bridge.ts) checks the signature and turns the call into an MCP event, and [the intake](packages/core/src/events/event-intake.ts) takes each event once, by its ID, across a restart.
2. **The ticket joins the queue.** [The ticket intake](packages/core/src/tracker/ticket-intake.ts) checks who handed the work over, waits for a free place, then claims the ticket.
3. **A worker starts.** [The start](packages/core/src/workers/start/start-worker.ts) refuses a person outside the allowed starters and a second worker on one ticket, then picks a name and opens the session.
4. **Its turn waits for a slot.** [The lifecycle](packages/core/src/workers/turn/lifecycle.ts) runs a few turns at once. [The turn](packages/core/src/workers/turn/worker-turn.ts) holds the slot, saves the changes when it ends, and lets the worker sleep at no cost.
5. **Its sandbox opens.** [The worker sandbox](packages/core/src/workers/sandbox/worker-sandbox.ts) clones, installs, and restores the saved changes. [Each container](packages/sandbox-docker/src/locked-container.ts) is locked, and its only way out is [the credential proxy](packages/egress/src/credential-proxy.ts).
6. **The model works.** [The harness of a worker](packages/core/src/workers/harness.ts) lists every plugin it runs with: the coding tools, the skills, the budget, the rules, the feedback.
7. **It acts on a service through MCP.** [The MCP servers](packages/core/src/mcp/mcp-servers.ts) of the project are mounted on the host, so a token never enters a sandbox. [The rules of GitHub](packages/github/src/plugins/own-pull-request.ts) keep a worker on its own pull request.
8. **It needs a person, or not.** [A wait](packages/core/src/workers/people/person-inputs.ts) ends the turn. The answer comes from [the chat](packages/chat/src/worker-threads/worker-threads.ts), [the tracker](packages/linear/src/delegation) or any MCP client, and wakes the worker.
9. **The pull request moves.** [The watcher](packages/github/src/pull-requests/pull-request-watcher.ts) reads GitHub outside any model turn. It turns [red checks](packages/github/src/pull-requests/red-checks.ts) and [comments](packages/github/src/pull-requests/comment-events.ts) into messages to the worker, and [merges](packages/github/src/pull-requests/merge-readiness.ts) once the page is ready.
10. **The task ends.** [The finish steps](packages/core/src/workers/turn/finish-steps.ts) run in order, each one once across a restart: record the outcome, destroy the sandbox, forget the saved changes, archive the session, free the place.

## What survives a restart

The host can stop at any moment. The sessions, the events and the saved changes live in Postgres, so a turn that was cut runs again, a wait keeps its question, and a worker comes back in a fresh sandbox with its branch.

## What changes a dependency

A few TanStack packages run with a patch of ours. [`patches/`](patches/README.md) says what each one adds and when it goes.
