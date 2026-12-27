# Slack

Mention the orchestrator in a channel where it is a member, and it answers in the thread. The orchestrator is the one you talk to: it answers you, and hands the work to its workers.

## Talk to the orchestrator

1. Add the orchestrator to a channel.
2. Mention it in a message.
3. Read its answer as it writes it, in the thread of your message.

A reply in that thread reaches it too, also while it works, and so does a direct message. Each file it reads and each step it takes shows as a card above its answer.

## What the orchestrator answers

- **The code**: it reads the code your team connected, as it is on the main line, and names the files it read. It never builds the code, so it says so when the answer sits in a file that only a build makes.
- **The tickets**: when your team connected Linear, it reads the tickets, and creates one when a person allowed to hand work over asks for it.
- **The review pages**: when your team connected GitHub, it reads a review page, a file on another line of work, and who last changed a file and why. It writes nothing on GitHub.
- **The work**: it tells which worker works on what, right now.
- **New work**: it starts a worker on a task that needs one, such as a ticket to take to a pull request.

When numbers read better as a picture, it adds a card under its answer: a table, a chart, or a few key figures.

## Send it a file or a link

Drop a screenshot, a PDF or a text file in your message, and the orchestrator reads it with your words.

- **Pictures and PDFs**: it reads them when its model does.
- **Text files**, such as a web page, a note or a data table: it reads them as text.
- **A file it cannot read**, such as an archive or a voice note: it names it in its answer, with the reason.
- **A link**: it gets the whole address, even when Slack shows it shortened.

Your team can narrow the files it reads, down to one type or to none.

## Ask it for a file

Ask for a file in your own words, such as a slide deck of a topic, or the notes a review page changed. The orchestrator writes it and drops it in the thread, under its answer. Click it to download it.

It writes the files that are text: a web page or a slide deck, a note, a data table, code. It also sends a file it finds or makes in its closed box, such as a picture of the code or a chart a worker drew.

A picture from a worker at work shows in its own message, under its name. Any other file from it shows under the orchestrator, with a line that names the worker that made it.

A file that holds a secret of your team never leaves its closed box: Workcell tells you so instead.

## Who the orchestrator answers

- **The people on the allowed list** talk to it in any channel where it is a member. They start, steer and stop work.
- **Everyone else** asks questions in the channels your team opened to it. A request for work gets a short no: only the people on the allowed list start work.
- **Elsewhere**, it stays silent, and so it does in the channel where it sorts the review requests.

## Let it sort the review requests

Your team can give the orchestrator one channel where people ask for approvals. It reads the review pages they link, and posts a short brief in the channel of your reviewers. It writes nothing in the channel where people ask, even when someone mentions it there.

1. Read the brief: what the page is for, then what it changes in the part your team owns.
2. Open the page when the brief asks for a review: it mentions your reviewers. The orchestrator always asks for one when the change is too long for it to read whole, or touches a kind of file your team chose to always read, such as the notes written for agents.
3. Click the approve button when every change in your part is routine, or repeats a page of the same person that your team approved before. The brief then links that page. The button approves with the GitHub account your team chose, and only the owner of that account sees it.

- **Nothing to do**: when the page touches nothing your team owns, the brief says so and mentions nobody.
- **A page your team approved already**, or a page that is merged or closed, gets no brief. A new version that cancels the approval gets one when someone asks again.
- **A request sent while Workcell is off** gets its brief at the next start, when it is a few days old at most. What people asked before Workcell first read the channel stays as it is.
- **A page it cannot read**: it tries again a few times, then asks your reviewers to have a look.
- **The requests of your reviewers themselves** get no brief.

## Follow a worker at work

Each worker that works on a task opens its own thread, under its own name and picture, and writes in a few short lines, like a teammate.

1. Open the thread of the worker in the channel your team chose for the work.
2. Read its plan: one list of steps, ticked as the worker goes.
3. Reply in the thread to steer it, or to answer its question.
4. Answer its rare approvals with the buttons: Approve runs the action, Reject refuses it.

A reply wakes a worker that sleeps. The stop button stops the worker at once, also while it waits for you.

## Answer an approval

A worker does its work alone, and it never does the dangerous actions, such as an erase of history on GitHub. It asks you only for an action it cannot judge safe by itself. It then waits, at no cost, until you answer.

1. Read the action in its message, in the thread.
2. Click Approve, or click Reject.
3. Read the decision and its author on the message. The worker goes on.

The buttons show only for the people on the allowed list. An approval waits for its answer across a restart of Workcell. A reply in the thread instead of a button refuses the action, with your words as the reason.

## What you see

- **A first message, the moment the worker starts**: it greets you with its name, says what it takes and that it sets up, with the links your team chose, such as its ticket or its review page. Its plan follows in the same thread.
- **A name and a picture** for each worker, drawn at random from the list your team set.
- **A status on the thread, under the worker's name**: "working" while the worker thinks, with its name marked as in line while it waits for its turn, "waiting" when it asks you, "ready" when it waits for you, "closed" when its work is done.
- **A stop button** on the thread, and a Stop button on its first message.
- **A line at each step of its review page**: checks green, in line to merge, then the report with its link once merged.

## Today

- **Work starts from a ticket or from the orchestrator.**
- **Each conversation with the orchestrator has a budget** that your team sets. Past it, the orchestrator says so and stops: start a new thread to go on.
- **A question from a worker lists its choices.** Answer with a number, a choice, or your own words.
- **A worker that uses its budget asks before it spends more.** Answer in your own words: the worker reads your answer, then goes on or stops.
- **One button answers every action of a step.** A worker that asks for several actions in one step lists them in one message.

## What the orchestrator and the workers never do

- Take work, or a reply, an approval or a stop for a worker at work, from someone outside the allowed list.
- Read a channel it is not a member of.
- Answer a thread it did not join, unless you mention it.
- Answer in a channel shared with another company.
- Approve a review page by itself: a person clicks, and a page that changed since the brief stays as it is.
- Change a file in the code it reads, or write on GitHub.

Next: hand a small task to the orchestrator, then open the thread of its worker and read its plan.
