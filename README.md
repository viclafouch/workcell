# Workcell

Coding agents that take a ticket to a merged pull request, each one in its own sandbox. Built on [TanStack AI](https://tanstack.com/ai).

> [!WARNING]
> Workcell is early work. It is not on npm yet, and its API changes without notice.

## Two kinds of agent

- **The orchestrator** is the one people talk to. It answers on the code and the work, then starts and follows the workers.
- **A worker** takes one task to its end, alone: it writes the change, opens the pull request, and answers the checks and the reviews until the merge.

## What it holds to

- **No key enters a sandbox.** The agents think on the host, and act in a locked box that reaches only what the project allows.
- **A sleeping worker costs nothing.** It waits for days, and wakes with its whole context, also after a restart.
- **Every run is bounded and visible.** Each task has a budget, and leaves a trace with its cost.
- **A person is a last resort.** Only the people a project names hand work over, and a worker asks them when it truly needs to.
- **Any project.** The model, the chat, the tracker, the image and the skills are the project's own, and each service comes through its MCP server.

## Find your way

- [`docs/`](docs): what the agents do with each tool, for the people who work with them.
- [`packages/`](packages): one job each. The `description` of a package says which.
- [`patches/`](patches): what Workcell adds to TanStack until TanStack ships it.

## License

[MIT](./LICENSE)
