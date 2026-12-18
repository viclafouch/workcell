# Linear

Hand over a ticket in Linear, and a worker takes it as soon as one is free.

## Two ways to hand a ticket over

- **Delegate it.** Pick the agent in the assignee menu of the ticket. You stay the owner, and the agent works for you.
- **Label it.** Add the label your team chose for ready work.

Either way, the ticket needs the label your team set for the code project of the change. Your team picks which of the two ways it turns on.

## Delegate a ticket

1. Open a ticket that has not been done yet.
2. Add the label of the code project.
3. In the assignee menu, pick the agent. Linear lists it as the agent your team installed.
4. Read the work panel that opens on the ticket: the agent answers there within seconds.

The panel is where the worker shows its steps: it started, it waits for an answer, it opened a review page, it finished or it stopped and why. Write in the panel to answer its question or to add a detail: the worker reads it as it works.

When Workcell cannot take the ticket, it says why in the panel: the code project label is missing, or the person who handed it over is not on your team's list of people who can start a worker. A mention of the agent in a comment opens the panel too: Workcell then asks you to delegate the ticket.

## Label a ticket

1. Open a ticket that has not started yet.
2. Add the label your team chose for ready work.
3. Add the label of the code project.
4. Wait for a free worker. The ticket moves to "in progress" on its own: the worker has it.

## When all workers are busy

Your team sets how many workers work at once. When they are all busy, the ticket waits in line, in the order Linear shows by priority, and the next one starts as soon as a worker finishes its task.

The worker then reads the ticket, writes the change, and opens a review page on GitHub. The GitHub page tells what happens next.

## What the worker does in Linear

Once your team installed the agent, every comment, step and ticket of a worker or of the orchestrator shows under the agent's name, never under a person of your team. A team without the agent gives the worker the Linear key of one person, and the worker writes under that person's name.

- **Reads** the ticket, its comments, its project, its milestone and its linked documents.
- **Comments on its own ticket** whenever it needs to, with no question asked.
- **Shows its steps** in the work panel of a delegated ticket.
- **Leaves the rest alone.** It never writes on another ticket, a status or a label.
- **Takes one ticket once.** A ticket never gets two workers, even after a restart, and even when it is both labelled and delegated.

## When the worker cannot start

The ticket goes back to the state it had. Workcell tries it again the next time it starts.

## What never happens

- A worker starts on a ticket that nobody on your team's list handed over.
- A worker reads a message in the work panel from someone outside that list. The panel says so instead.
- More workers run at once than your team allows, even when the chat asks for one.
- A worker edits another ticket, or a comment.
- A worker guesses what a ticket says when Linear is down. It says so instead.

## Watch out

Anyone in your Linear workspace can add the ready label or delegate a ticket. Only the people on your team's list start a worker, but each worker spends real money on the AI model. Hand over only the tickets you mean to.

## Set up the agent in Linear

Delegation needs the agent installed in your Linear workspace once:

1. A Linear admin of your workspace creates the agent in the Linear settings, with its name and picture.
2. The admin turns on the agent's own login, so it acts as itself with no person signed in.
3. The admin turns on the calls for the work panels, so Linear tells Workcell the moment a ticket is delegated or a person writes in a panel.
4. Your team gives Workcell the two keys Linear shows for it, and the Linear names of the people who can start a worker.

With those two keys, nobody's personal Linear key is needed: Workcell asks Linear for its own pass, renews it before it runs out or as soon as Linear refuses it, and keeps it on its own machine, never inside a worker's box.

## How Workcell hears from Linear

When your team connects Linear to Workcell, Linear calls it the moment a label lands or a ticket is delegated, and a free worker takes the ticket soon after. Workcell checks each call with a secret it shares with Linear alone, takes each one once, and reads the whole queue again when it starts. A team that has not connected Linear keeps working: Workcell then looks at Linear at the pace your team chose.

Next: pick a small ticket, add the code project label, delegate it to the agent, and read its work panel.
