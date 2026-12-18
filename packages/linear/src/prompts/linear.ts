export const TICKET_CREATION = 'create a Linear ticket'

export function noWriteLine() {
  return 'You write nothing in Linear.'
}

export function commentLine(ownTicket: string, tool: string) {
  return `You comment on ${ownTicket} with ${tool}, with no question. Any other Linear write is refused.`
}

export function createLine(tool: string) {
  return `You create a Linear ticket with ${tool}, with no id, when an allowed starter asks for one. Any other Linear write is refused.`
}

export function linearPrompt(readTools: readonly string[], writeLine: string) {
  return [
    `You read Linear with ${readTools.join(', ')}: find them by search or by name.`,
    'When the search finds none of them, the Linear server is down: say so, and never guess what a ticket says.',
    writeLine
  ].join('\n')
}

type TicketTaskParams = {
  identifier: string
  title: string
  url: string
  repository: string
}

export function ticketTask({
  identifier,
  title,
  url,
  repository
}: TicketTaskParams) {
  return `Take the Linear ticket ${identifier} "${title}" (${url}) to a pull request on ${repository}.`
}

export function ticketFact(ticket: string) {
  return `The ticket of this task: ${ticket}.`
}

export type RepositoryLabels = Readonly<Record<string, string>>

export function repositoryLabelList(repositoryLabels: RepositoryLabels) {
  return Object.keys(repositoryLabels).join(', ')
}

type TicketWayInParams = {
  readyLabel: string
  repositoryLabels: RepositoryLabels
  tracker: string
}

export function ticketWayIn({
  readyLabel,
  repositoryLabels,
  tracker
}: TicketWayInParams) {
  return `A Linear ticket that carries the label ${readyLabel} and a repository label (${repositoryLabelList(repositoryLabels)}) joins the queue of ${tracker}`
}

type DelegationWayInParams = {
  repositoryLabels: RepositoryLabels
  tracker: string
}

export function delegationWayIn({
  repositoryLabels,
  tracker
}: DelegationWayInParams) {
  return `A Linear ticket that an allowed starter delegates to the orchestrator, with a repository label (${repositoryLabelList(repositoryLabels)}), joins the queue of ${tracker}`
}

export function delegationAck(ticket: string) {
  return `On it: a worker takes ${ticket} as soon as a place frees.`
}

export function delegationRefusal() {
  return 'Only an allowed starter can hand a ticket to me: this delegation starts no worker.'
}

export function delegateHint(ticket: string) {
  return `Delegate ${ticket} to me to start work on it.`
}

export function writerRefusal() {
  return 'Only an allowed starter can write to the worker of this ticket: your message reaches nobody.'
}

export function workerFinishedLine(worker: string) {
  return `${worker} finished this ticket: delegate it to me again to start another worker.`
}

export function delegatorBlocker(creatorId: string | undefined) {
  return `${creatorId ?? 'Nobody'} may not start a worker: only an allowed starter can delegate a ticket.`
}

export function workerStartedLine(worker: string, ticket: string) {
  return `${worker} started on ${ticket}.`
}

export function workerWaitsLine(worker: string) {
  return `${worker} waits for an answer: write it in this session.`
}

export function pullRequestOpenedLine(worker: string, url: string) {
  return `${worker} opened a pull request: ${url}`
}

export function workerDoneLine(worker: string) {
  return `${worker} finished.`
}

export function workerStoppedLine(worker: string, cause: string | undefined) {
  return `${worker} stopped: ${cause ?? 'it gave no cause.'}`
}
