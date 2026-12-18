import type { Maybe } from '@octokit/graphql-schema'
import type { NewIntervention, TaskEnd, WakeWorkerParams } from '@workcell/core'
import type { RequestMergeParams } from '#/api/merge-api.ts'

export const END_TURN = 'Then end your turn.'

export function isOneOf<Value>(
  values: ReadonlySet<Value>,
  value: Maybe<Value> | undefined
) {
  return value !== null && value !== undefined && values.has(value)
}

type PullRequestEventKind =
  | 'red-check'
  | 'red-round-cap'
  | 'person-check'
  | 'green-check'
  | 'ready'
  | 'approval-wait'
  | 'review-comment'
  | 'comment'
  | 'review'
  | 'conflict'
  | 'review-gate'
  | 'merge-queue-entry'
  | 'merge-queue-ejection'
  | 'merged'
  | 'closed'
  | 'merge-refused'
  | 'person-commit'

type PullRequestAction =
  | {
      type: 'wake'
      delivery: WakeWorkerParams['delivery']
      message: string
      intervention?: NewIntervention
    }
  | { type: 'post'; line: string }
  | { type: 'merge'; request: RequestMergeParams }
  | { type: 'intervene'; intervention: NewIntervention }
  | {
      type: 'finish'
      report: string
      outcome: TaskEnd
      intervention?: NewIntervention
    }

export type PullRequestEvent = {
  kind: PullRequestEventKind
  inputId: string
  action: PullRequestAction
  redRound?: string
}

type EventFacts = Pick<PullRequestEvent, 'kind' | 'action' | 'redRound'> & {
  id: string
}

export type EventOf = (facts: EventFacts) => PullRequestEvent

export function wake(
  delivery: WakeWorkerParams['delivery'],
  message: string,
  intervention?: NewIntervention
): PullRequestAction {
  return intervention === undefined
    ? { type: 'wake', delivery, message }
    : { type: 'wake', delivery, message, intervention }
}

export function post(line: string): PullRequestAction {
  return { type: 'post', line }
}
