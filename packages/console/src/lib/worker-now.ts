import type { WorkerView } from '@workcell/core'
import type { PullRequestVerdict } from '#/constants/pull-request-status.ts'
import { matchIsSandboxFailed } from '#/constants/worker-status.ts'

const firstLineOf = (text: string) => {
  return text.split('\n', 1)[0] ?? text
}

const sleepingLineOf = (verdict: PullRequestVerdict | null) => {
  if (verdict === null) {
    return 'Asleep until the next message.'
  }

  if (verdict.stateKey === 'merged') {
    return 'Its pull request merged.'
  }

  if (verdict.stateKey === 'closed') {
    return 'Its pull request closed without a merge.'
  }

  if (verdict.stateKey === 'queued') {
    return verdict.signal === 'danger'
      ? 'The merge queue cannot merge it.'
      : 'Waits for the merge queue. Nothing blocks it.'
  }

  if (verdict.signal === 'danger') {
    return verdict.hasRunningChecks
      ? 'Checks failed while others still run. The host wakes it once they end.'
      : 'Checks failed. The host woke it on them, or asked a person past its red rounds.'
  }

  const lines = {
    danger: 'Checks failed.',
    attention: 'Waits for its checks. Nothing blocks it.',
    success: 'Checks passed. Waits for its merge.',
    done: 'Checks passed. Waits for its merge.',
    neutral: 'Waits for its checks to report.'
  } as const satisfies Record<PullRequestVerdict['signal'], string>

  return lines[verdict.signal]
}

export const nowLineOf = (
  worker: WorkerView,
  verdict: PullRequestVerdict | null
) => {
  const { phase, command, waits, sandboxFailure } = worker

  if (sandboxFailure !== undefined && matchIsSandboxFailed(worker)) {
    return `Its sandbox failed: ${firstLineOf(sandboxFailure.cause)}`
  }

  const [wait] = waits

  const lines = {
    setup: 'Sets up its sandbox.',
    queued: 'Its sandbox is ready. It waits for a free turn.',
    model: 'Thinks about its next step.',
    tool:
      command === undefined ? 'Runs a tool.' : `Runs ${firstLineOf(command)}`,
    waiting:
      wait?.message === undefined
        ? 'Waits for a person to answer.'
        : `Asks: ${firstLineOf(wait.message)}`,
    idle: sleepingLineOf(verdict),
    finished: 'Its task ended.'
  } as const satisfies Record<WorkerView['phase'], string>

  return lines[phase]
}
