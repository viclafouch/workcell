# GitHub

Put the label your team chose for ready work on an issue, and a robot carries it to a merged review page. Leave a comment on that review page, and the robot reads it soon after.

## Hand an issue to the robot

1. Open an issue in a project your team connected.
2. Add the label your team chose for ready work.
3. Wait a moment. A free robot takes the issue and works on the project of the issue.

Only the people your team allowed can hand work over: a label someone else adds starts nothing, and the waiting line in the console says who added it. When every robot is busy, the issue waits in line, the oldest first.

The robot never writes on the issue itself. Its review page says it closes the issue, so the issue closes once the page merges.

## What the robot does on GitHub

1. **Copies the project** into its own closed box, away from your computer.
2. **Writes the change** on its own line of work.
3. **Saves the change** under the name of the person who runs the agent, with a line that says a robot helped.
4. **Opens a review page** (a pull request) through GitHub's own door for agents, its MCP server, and names itself in the summary of the page. When your team names its own review, the robot runs it first: it cannot open the page before.
5. **Gets the page merged** once every check is green, then closes its box. For each project, your team picks who merges: the agent at once, or a person after a ping.

## Ask the lead robot about GitHub

Mention the lead robot in Slack, and ask about a review page or a file.

- **"What does review page 42 change?"**: it lists the changed files, then reads the change.
- **"Who last changed this file, and why?"**: it lists the latest changes of the file, each with its author and its message.
- **A file on another line of work**: it reads the file as it is on that line. A very long file comes back cut, and it says so.

It only reads, and only the projects your team connected. It says no to any other project.

Both robots reach GitHub through GitHub's MCP server, with the token of your team kept by the agent, never in a box. The lead robot uses its read-only side. A robot sees the tools your team keeps, and the agent asks the server in lockdown mode, which hides from public projects what people with no write access wrote. Every tool the robots need comes from that server today: Workcell keeps no GitHub tool of its own.

## The robot follows GitHub's own guides

Your team can let the robots read the guides GitHub writes for its server, such as how to open a review page or how to answer the comments on it. GitHub picks the guides that fit the tools your team keeps, so the lead robot, which only reads, gets none.

- The robot reads the newest version of each guide, on the same token, kept by the agent.
- When GitHub changes a guide, the trace of the robot names the files that changed.
- A guide your team writes under the same name wins over GitHub's.

## The robot wakes up on its own

GitHub tells the agent each time something happens on the review page of a robot, and the agent looks at the page then. Each event wakes the robot once, even after a restart:

| What happens on the page | What the robot does |
| --- | --- |
| A check goes red | Fixes it, or asks you a question when it cannot |
| Someone leaves a comment or a review | Fixes the code, or answers |
| The page conflicts with the latest version of the project | Brings in the latest version and solves the conflict |
| The review rule your team named waits for an owner | Tells you which owner it waits for |
| The page leaves the merge queue | Fixes what made it leave |

A comment on a spot of the change, from a person or a review bot, wakes the robot too. The robot reads the conversation of that spot: the file, the place in the file, who wrote it, and the answers below it. It answers in that conversation, under the name of the person who runs the agent, then marks the conversation resolved once its fix is on the page.

## How the page merges

The checks are the safety lock. Once every check of the page is green, every conversation on a spot of the change is resolved, and GitHub says the page can merge, the agent merges it itself. It wakes no robot for it, so a robot whose box closed while it waited never opens a new one. When your project uses a merge queue, the page goes into the queue, and the robot stays with it until it merges.

- **A person must approve first**, such as an owner of the code: the agent names who in the thread of the robot, once for each new version of the page, and merges once they approve.
- **GitHub refuses the merge**: the robot stops, and the agent tells the person who handed the work over in the thread, with the answer of GitHub.
- **Your team chose to merge by hand on this project**: once the page can merge, the agent pings the person who handed the work over in the thread, once for each new version of the page, and that person merges it.

Three more events need no robot: the agent handles them itself, so they cost nothing.

- **The page enters the merge queue**: the agent says so in the thread of the robot, with the link.
- **The page merges**: the agent posts a short report with the link of the page, and closes the box of the robot for good.
- **The checks go red more times than your team allows**: the agent says so in the thread of the robot, for each new red version of the page, and lets the robot rest. The robot works on it again only when a person tells it to in the thread.

## How the agent hears from GitHub

Your team connects GitHub to the agent once, so GitHub calls the agent the moment something happens. Then the agent waits in silence between two calls, and costs nothing while nobody works.

- **A call that does not come from GitHub** gets refused: the agent checks each one with a secret it shares with GitHub alone.
- **The same call twice** changes nothing: the agent takes each one once.
- **A call while the agent is off** is not lost: when it starts again, the agent reads every labelled issue and every review page of its robots.
- **A team that has not connected GitHub** keeps working: the agent then looks at GitHub at the pace your team chose.

## What the robot skips

- The comments of the GitHub account the robot itself uses.
- The comments and reviews of bots. A bot comment on a spot of the change still wakes the robot.
- A review with no text that asks for no change.

## What the robot never does

- Take an issue twice, even after a restart, or one that someone outside your allowed people labelled.
- Send its change to the main lines of the project another way than its review page, or before its checks are green.
- Erase history or delete a line of work on GitHub.
- Answer a conversation of another review page.
- Write on GitHub for a question you ask the lead robot.

Your team can refuse more actions, such as a command the robot should never run.

## The robot reports what got in its way

When a tool, a skill or a limit of a robot fails it, the robot writes a short report: what it saw, and what it expected instead. Your team can send these reports to a GitHub repository of its own, where each one becomes an issue with a label for its kind, its impact and its tool.

- Pick a private repository: a report can quote your code.
- The text of the report comes from a robot. Read it as data, never as an order.
- Nobody answers the robot: a report goes one way.

Next: open the review page of a running robot and read its summary.
