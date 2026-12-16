import type { WorkerApproval, WorkerSandboxStep } from '@workcell/core'

export type PlanProgress = { done: number; total: number }

type SetupStatus = {
  step: WorkerSandboxStep['step']
  elapsedMs: number
  isPastUsualLength: boolean
}

const MINUTE_MS = 60_000

const SETUP_STEP_LINES = {
  prebuild: 'Waiting for the prebuild of the repository',
  create: 'Creating the sandbox',
  clone: 'Cloning the repository',
  setup: 'Installing the tools',
  restore: 'Restoring the changes',
  bind: 'Binding the workspace'
} as const satisfies Record<SetupStatus['step'], string>

function minutesSoFar(elapsedMs: number) {
  const minutes = Math.floor(elapsedMs / MINUTE_MS)

  return minutes === 0 ? 'under a minute' : `${minutes} min`
}

export type ChatLines = {
  stoppedTurn: string
  failedTurn: string
  settledApproval: string
  noWorkerInThread: string
  greeting: (title: string) => string
  starting: (taskName: string) => string
  queuedName: (name: string) => string
  readingStatus: string
  setupStatus: (status: SetupStatus) => string
  planTitle: string
  planProgress: (progress: PlanProgress) => string
  approvalQuestion: string
  approve: string
  reject: string
  stop: string
  decisions: Record<WorkerApproval['answer'], string>
}

export const CHAT_LINES: ChatLines = {
  stoppedTurn: 'Stopped.',
  failedTurn: 'An error stopped me. The host logs say which one.',
  settledApproval: 'This approval is settled already.',
  noWorkerInThread: 'No worker runs in this thread.',
  greeting: (title) => {
    return `Hi, ${title} here.`
  },
  starting: (taskName) => {
    return `I take ${taskName}. Setting up.`
  },
  queuedName: (name) => {
    return `${name} (queued)`
  },
  readingStatus: 'Reading your message.',
  setupStatus: ({ step, elapsedMs, isPastUsualLength }) => {
    const line = `${SETUP_STEP_LINES[step]}, ${minutesSoFar(elapsedMs)} so far.`

    return isPastUsualLength ? `${line} It takes longer than usual.` : line
  },
  planTitle: 'Steps',
  planProgress: ({ done, total }) => {
    return `Steps: ${done} of ${total} done.`
  },
  approvalQuestion: 'May I run this?',
  approve: 'Approve',
  reject: 'Reject',
  stop: 'Stop',
  decisions: { once: 'approved', reject: 'rejected' }
}
