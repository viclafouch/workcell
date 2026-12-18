# GitHub

Put the label your team chose for ready work on an issue, and a worker carries it to a merged review page. Leave a comment on that review page, and the worker reads it soon after.

## Hand an issue to a worker

1. Open an issue in a project your team connected.
2. Add the label your team chose for ready work.
3. Wait a moment. A free worker takes the issue and works on the project of the issue.

Only the people your team allowed can hand work over: a label someone else adds starts nothing, and the waiting line in the console says who added it. When every worker is busy, the issue waits in line, the oldest first.

The worker never writes on the issue itself. Its review page says it closes the issue, so the issue closes once the page merges.

## What the worker does on GitHub

1. **Copies the project** into its own closed box, away from your computer.
2. **Writes the change** on its own line of work.
3. **Saves the change** under the name of the person who runs Workcell, with a line that says a worker helped.
4. **Opens a review page** (a pull request) through GitHub's own door for agents, its MCP server, and names itself in the summary of the page. When your team names its own review, the worker runs it first: it cannot open the page before.
5. **Gets the page merged** once every check is green, then closes its box. For each project, your team picks who merges: Workcell at once, or a person after a ping.

## Ask the orchestrator about GitHub

Mention the orchestrator in Slack, and ask about a review page or a file.

- **"What does review page 42 change?"**: it lists the changed files, then reads the change.
- **"Who last changed this file, and why?"**: it lists the latest changes of the file, each with its author and its message.
- **A file on another line of work**: it reads the file as it is on that line. A very long file comes back cut, and it says so.

It only reads, and only the projects your team connected. It says no to any other project.

The orchestrator and the workers reach GitHub through GitHub's MCP server, with the token of your team kept by Workcell, never in a box. The orchestrator uses its read-only side. A worker sees the tools your team keeps, and Workcell asks the server in lockdown mode, which hides from public projects what people with no write access wrote. Every tool the workers need comes from that server today: Workcell keeps no GitHub tool of its own.

## The worker follows GitHub's own guides

Your team can let the workers read the guides GitHub writes for its server, such as how to open a review page or how to answer the comments on it. GitHub picks the guides that fit the tools your team keeps, so the orchestrator, which only reads, gets none.

- The worker reads the newest version of each guide, on the same token, kept by Workcell.
- When GitHub changes a guide, the trace of the worker names the files that changed.
- A guide your team writes under the same name wins over GitHub's.

## The worker wakes up on its own

GitHub tells Workcell each time something happens on the review page of a worker, and Workcell looks at the page then. Each event wakes the worker once, even after a restart:

| What happens on the page | What the worker does |
| --- | --- |
| A check goes red | Fixes it, or asks you a question when it cannot |
| Someone leaves a comment or a review | Fixes the code, or answers |
| The page conflicts with the latest version of the project | Brings in the latest version and solves the conflict |
| The review rule your team named waits for an owner | Tells you which owner it waits for |
| The page leaves the merge queue | Fixes what made it leave |

A comment on a spot of the change, from a person or a review bot, wakes the worker too. The worker reads the conversation of that spot: the file, the place in the file, who wrote it, and the answers below it. It answers in that conversation, under the name of the person who runs Workcell, then marks the conversation resolved once its fix is on the page.

## How the page merges

The checks are the safety lock. Once every check of the page is green, every conversation on a spot of the change is resolved, and GitHub says the page can merge, Workcell merges it itself. It wakes no worker for it, so a worker whose box closed while it waited never opens a new one. When your project uses a merge queue, the page goes into the queue, and the worker stays with it until it merges.

- **A person must approve first**, such as an owner of the code: Workcell names who in the thread of the worker, once for each new version of the page, and merges once they approve.
- **GitHub refuses the merge**: the worker stops, and Workcell tells the person who handed the work over in the thread, with the answer of GitHub.
- **Your team chose to merge by hand on this project**: once the page can merge, Workcell pings the person who handed the work over in the thread, once for each new version of the page, and that person merges it.

Three more events need no worker: Workcell handles them itself, so they cost nothing.

- **The page enters the merge queue**: Workcell says so in the thread of the worker, with the link.
- **The page merges**: Workcell posts a short report with the link of the page, and closes the box of the worker for good.
- **The checks go red more times than your team allows**: Workcell says so in the thread of the worker, for each new red version of the page, and lets the worker rest. The worker works on it again only when a person tells it to in the thread.

## How Workcell hears from GitHub

Your team connects GitHub to Workcell once, so GitHub calls Workcell the moment something happens. Then Workcell waits in silence between two calls, and costs nothing while nobody works.

- **A call that does not come from GitHub** gets refused: Workcell checks each one with a secret it shares with GitHub alone.
- **The same call twice** changes nothing: Workcell takes each one once.
- **A call while Workcell is off** is not lost: when it starts again, Workcell reads every labelled issue and every review page of its workers.
- **A team that has not connected GitHub** keeps working: Workcell then looks at GitHub at the pace your team chose.

## What the worker skips

- The comments of the GitHub account the worker itself uses.
- The comments and reviews of bots. A bot comment on a spot of the change still wakes the worker.
- A review with no text that asks for no change.

## What the orchestrator and the workers never do

- Take an issue twice, even after a restart, or one that someone outside your allowed people labelled.
- Send a change to the main lines of the project another way than a review page, or before its checks are green.
- Erase history or delete a line of work on GitHub.
- Answer a conversation of a review page that another worker opened.
- Write on GitHub for a question you ask the orchestrator.
- Approve a review page with no click of a person. The approve button of a brief, in Slack, is the one way the orchestrator approves.

Your team can refuse more actions, such as a command the worker should never run.

## The worker reports what got in its way

When a tool, a skill or a limit of a worker fails it, the worker writes a short report: what it saw, and what it expected instead. Your team can send these reports to a GitHub repository of its own, where each one becomes an issue with a label for its kind, its impact and its tool.

- Pick a private repository: a report can quote your code.
- The text of the report comes from a worker. Read it as data, never as an order.
- Nobody answers the worker: a report goes one way.

Next: open the review page of a running worker and read its summary.
