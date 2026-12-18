# Workcell

Coding agents that take an issue to a merged pull request, each one in its own sandbox. Built on [TanStack AI](https://tanstack.com/ai).

> [!WARNING]
> Workcell is early work. It is not on npm yet, and its API changes without notice.

## How it works

- **A trigger** hands over a task: a label on a Linear ticket today.
- **A worker** takes the task to a pull request in its own Docker sandbox: it clones, installs, changes, tests and pushes.
- **The host** runs the agent loop, keeps every secret, and stores every thread in Postgres. The model never sees a token.
- **A worker sleeps at no cost** while it waits, and wakes up on a reply or on a pull request event, also after a restart.
- **A chat** carries the questions of the worker and the answers of a person, on any platform that [Chat SDK](https://chat-sdk.dev) adapts: Slack, Microsoft Teams, Discord, Telegram, WhatsApp and more.
- **Every run is bounded**: each task has a cost budget, and every turn is traced with its cost.
- **Agents report what got in their way**: the orchestrator and the workers call `submit_feedback` when a tool, a skill or a limit fails them. The host scrubs the credentials, emails and signed URLs out of each report, joins the code of the failure it is about, and keeps it in the session log. The `feedback.deliver` option of `openWorkcell` also sends it to the people who run the project, and a report on a tool of an MCP server goes to the team behind that server too, when its entry turns `feedback` on. The report goes one way: nobody answers the agent.
- **A schedule starts a worker at a fixed time**: each entry of the `schedules` option names a cron rule, a starter, a repository and a task. A slot starts one worker, across a restart and across hosts on one database.
- **A weekly retro learns from the week**: a schedule with the `retro` skill reads the outcomes, the interventions, the failures of each tool, the tool sequences that repeat and the reports of the agents, then proposes its few lessons as pull requests on the files the agents already read. A person merges each one or closes it.

## How the code is laid out

[ARCHITECTURE.md](ARCHITECTURE.md) follows one task through the code, from the ticket to the merge, with a link at each step.

## The options of a project

`openWorkcell` opens everything. The two kinds of agent are two blocks that read alike, each with its limits, skills, MCP servers and plugins:

```ts
await openWorkcell({
  logger,
  secrets,
  senders: { starterIds },
  store: { database, migrateCommand },
  models: { worker, compaction, pricing },
  sandboxes: { provider, repositories },
  workers: {
    names,
    gitIdentity,
    capacity,
    maxRunningTurns,
    limits,
    skills,
    plugins
  },
  orchestrator: { name, model, library, limits, plugins }
})
```

Leave `orchestrator` out, and the project runs workers alone.

## The sandbox of a worker

`@workcell/sandbox-docker` runs each sandbox as a locked container:

- **It has no privilege**: every Linux capability is dropped, and no program in it can gain one. An image that runs as root is refused, so its Dockerfile ends with a `USER` line. A container from before a lock was added is replaced, not resumed.
- **It is bounded**: the memory the project sets, no swap, and a cap on its processes.
- **It shares nothing**: no volume is common to two sandboxes, so a worker cannot change the packages the next one runs. `prebuiltDockerSandbox` keeps the start fast: it bakes the install of a repository into an image, and refreshes it when the lockfile moves.
- **It reaches an allowlist only**, through the credential proxy of `@workcell/egress`, which holds each token on the host.

## The clone of a worker

`workerRepo` clones the repository of a worker with its whole history. The worker then reads, rebases and resumes any branch with every git command. It takes the options of `githubRepo` from `@tanstack/ai-sandbox`:

```ts
defineWorkspace({ source: workerRepo({ repo: 'owner/app', ref: 'main' }) })
```

Pass `depth` to trade history for a faster start:

| `depth` | Start | History in the sandbox |
| --- | --- | --- |
| `'full'`, the default | The slowest: the clone holds the whole repository | Every branch and every commit |
| A number | Faster | The last commits of one branch. The worker learns it, and fetches more with a depth |

## The setup of a worker sandbox

A fresh sandbox runs its steps in order: create, clone, setup (one step per group of setup commands), restore the saved changes, then bind. Each step logs its name, its commands and its duration, and the tail of its output when it fails. The clone gives up on a stalled transfer.

Each step has a time limit, and `stepLimitsMs` sets it per repository, beside its sandbox:

```ts
sandboxes: {
  provider,
  repositories: {
    'owner/app': { sandbox, stepLimitsMs: { setup: 10 * 60_000 } }
  }
}
```

A step that fails or goes past its limit destroys the sandbox, and the setup runs once more on a fresh one. A second failure ends the task as blocked, with the step and its cause.

## The MCP servers of a project

Every service a worker acts on comes through its official MCP server. A project lists its servers in `workers.mcpServers` for the workers, and in `orchestrator.mcpServers` for the orchestrator. One entry adds a service, with no package:

```ts
mcpServers: {
  ...linearServer({ secretName: 'LINEAR_API_KEY', access: 'comment' }),
  ...githubServer({ access: 'pull-request', reader }),
  docs: {
    url: 'https://mcp.example.com/mcp',
    secretName: 'DOCS_TOKEN',
    tools: ['search_docs'],
    allow: ['search_docs']
  }
}
```

- **`secretName`** names a secret of the host. The host sends its value to the server as a bearer token, and no sandbox ever holds it. A host that holds no secret of that name refuses to start.
- **`tools`** keeps only the tools a project uses. Without it, every tool of the server stays.
- **`allow`** names the tools that run with no approval. Any other tool asks the person in the chat when the orchestrator calls it, and is refused with its cause when a worker calls it: a worker has nobody to ask.
- **`trusted`** says that the project trusts what the server tells about its own tools. A tool it marks read-only then runs with no approval, and runs again after a host restart that cut its call. Without it, the mark counts for nothing, as [the MCP spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) asks: a server that lies gets no write through. `githubServer` and `linearServer` set it.
- **`headers`** carries the settings a server reads from a header, such as the toolsets of GitHub's server.
- **`feedback`** names the feedback tool of the server, such as `submit_feedback`. A report on a tool of that server then reaches its team too, without the links, the paths and the names of your repositories. Without it, no report leaves your team.

The model gets none of these tools up front: it finds each one by search when it needs it, so a project can mount many servers and pay for the tools it uses only. A tool that may write never runs again after a host restart that cut its call: the model learns that it may or may not have run. A server that fails to connect leaves the others working, and its status reaches the log.

## The MCP server of the host

The `mcp` option serves the orchestrator, the workers and the views of the console to any MCP client, with one token per person of the project. A client lists only the tools its person can call: a colleague gets no write on a worker. The URL of the server narrows the list further, to the tools that only read or to some groups of tools, so a client with a small context or a narrow job loads less. The instructions of the server name only the tools it lists.

## Packages

Each integration is its own package, and a project picks the ones it uses.

| Package | What it brings |
| --- | --- |
| `@workcell/core` | The agents: the orchestrator, the worker engine, the budget, the skills, the schedules, the events and the MCP server |
| `@workcell/postgres` | The memory of the host on plain Postgres: the TanStack stores of the sessions, the saved changes of the workers, and their migrations |
| `@workcell/egress` | What may leave a sandbox: the allowlist of hosts, and the proxy that holds each credential outside the box |
| `@workcell/sandbox-docker` | The locked Docker sandbox, with its egress network, and `prebuiltDockerSandbox`, the prebuilt image of a repository |
| `@workcell/github` | The pull request watcher, the pull requests the console shows, the entry of GitHub's MCP server with the rules that keep a worker on its own pull request, the finish refusal while a pull request is open, and the feedback destination that opens a labelled issue in a repository you name, or comments on the open issue of the same problem |
| `@workcell/linear` | Linear tickets as triggers, the tracker the console shows, and the entry of Linear's MCP server with its rules |
| `@workcell/chat` | The chat of the workers and of the orchestrator on [Chat SDK](https://chat-sdk.dev), and `show_card`: tables, charts and key figures as native cards |
| `@workcell/chat-slack` | What Slack adds on top of Chat SDK: the name and the picture of each worker, the session status, the card limits, the token checks and the Slack link of a thread in a feedback report |
| `@workcell/host` | What the host process needs on a machine: the logger, the secret stores, the traces, the models, the login service, the live view and the machine check |
| `@workcell/evals` | The eval set on [vitest-evals](https://vitest-evals.sentry.dev): the tasks a worker got wrong as Harbor task folders, a worker harness that reruns each one from its base commit with the remote out of reach, a `decide()` judge that compares the change to the one a person merged, and a report of pass^k, pass@k, cost and time per case, model beside model |

## License

[MIT](./LICENSE)
