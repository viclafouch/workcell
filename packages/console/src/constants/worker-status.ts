import type { WorkerView } from '@workcell/core'
import { WORKER_PHASES } from '@workcell/core/client'

export type StatusTone = 'running' | 'waiting' | 'success' | 'failed' | 'idle'

export type Outcome = NonNullable<WorkerView['outcome']>['value']

type Phase = WorkerView['phase']

export type WorkerStatus = {
  tone: StatusTone
  label: string
  hint: string
}

const PHASE_TONES = {
  setup: 'running',
  queued: 'idle',
  model: 'running',
  tool: 'running',
  waiting: 'waiting',
  idle: 'idle',
  finished: 'idle'
} as const satisfies Record<Phase, StatusTone>

export const phasesOfTone = (tone: StatusTone) => {
  return Object.entries(PHASE_TONES).flatMap(([phase, phaseTone]) => {
    return phaseTone === tone ? [phase] : []
  })
}

const RESTING_PHASES = new Set<Phase>(['idle', 'finished'])

export const matchIsActivePhase = (phase: Phase) => {
  return !RESTING_PHASES.has(phase)
}

export const matchIsSandboxFailed = ({
  phase,
  sandboxFailure
}: Pick<WorkerView, 'phase' | 'sandboxFailure'>) => {
  return sandboxFailure !== undefined && phase === 'idle'
}

const phaseStatusOf = (phase: Phase): WorkerStatus => {
  return { tone: PHASE_TONES[phase], ...WORKER_PHASES[phase] }
}

export const OUTCOME_STATUSES = {
  success: {
    tone: 'success',
    label: 'Merged',
    hint: 'A person merged its pull request as it was.'
  },
  flawed: {
    tone: 'waiting',
    label: 'Merged after changes',
    hint: 'A person asked for changes before merging its pull request.'
  },
  blocked: {
    tone: 'failed',
    label: 'Blocked',
    hint: 'It stopped and named why.'
  },
  manual: {
    tone: 'idle',
    label: 'Taken over',
    hint: 'A person finished the task by hand.'
  }
} as const satisfies Record<Outcome, WorkerStatus>

export const OUTCOMES = [
  'success',
  'flawed',
  'blocked',
  'manual'
] as const satisfies readonly Outcome[]

const OUTCOME_STATUSES_WITHOUT_PULL_REQUEST = {
  ...OUTCOME_STATUSES,
  success: {
    tone: 'success',
    label: 'Done',
    hint: 'It finished its task with nothing to merge.'
  },
  flawed: {
    tone: 'waiting',
    label: 'Done after changes',
    hint: 'A person asked for changes before it finished.'
  }
} as const satisfies Record<Outcome, WorkerStatus>

const SETUP_STEP_NAMES = {
  prebuild: 'wait for the prebuild',
  create: 'creation',
  clone: 'clone',
  setup: 'setup commands',
  restore: 'restore of its changes',
  bind: 'binding'
} as const satisfies Record<
  NonNullable<WorkerView['sandboxFailure']>['step'],
  string
>

const sandboxFailedStatus = ({
  step,
  cause
}: NonNullable<WorkerView['sandboxFailure']>): WorkerStatus => {
  return {
    tone: 'failed',
    label: 'Sandbox failed',
    hint: `The ${SETUP_STEP_NAMES[step]} of its sandbox failed: ${cause}`
  }
}

export const statusOfWorker = ({
  phase,
  outcome,
  pullRequest,
  sandboxFailure
}: Pick<
  WorkerView,
  'phase' | 'outcome' | 'pullRequest' | 'sandboxFailure'
>): WorkerStatus => {
  if (outcome === undefined) {
    return sandboxFailure !== undefined &&
      matchIsSandboxFailed({ phase, sandboxFailure })
      ? sandboxFailedStatus(sandboxFailure)
      : phaseStatusOf(phase)
  }

  const status = (
    pullRequest === undefined
      ? OUTCOME_STATUSES_WITHOUT_PULL_REQUEST
      : OUTCOME_STATUSES
  )[outcome.value]

  return outcome.cause === undefined
    ? status
    : { ...status, hint: outcome.cause }
}

export const matchIsLiveTone = (tone: StatusTone) => {
  return tone === 'running'
}
