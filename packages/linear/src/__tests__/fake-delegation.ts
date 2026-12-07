import type { ListedWorker, MessageWorkerParams } from '@workcell/core'
import { TEST_STARTER } from '@workcell/core/testing'
import {
  APP_CREDENTIALS,
  fakeLinear,
  INTAKE,
  type PollerWorkers
} from '#/__tests__/fake-linear.ts'
import { createLinearAppApi } from '#/delegation/agent-session-api.ts'
import { createDelegationIntake } from '#/delegation/delegation-intake.ts'

export type MessagedWorker = Pick<
  MessageWorkerParams,
  'threadId' | 'inputId' | 'message'
> & { sender: string }

export type KnownWorker = Pick<
  ListedWorker,
  'threadId' | 'inputId' | 'name' | 'outcome'
>

type OpenDelegationParams = PollerWorkers & {
  knownWorkers?: readonly KnownWorker[]
  messaged?: MessagedWorker[]
}

export function activities() {
  return fakeLinear.activities.map(({ session, type, body }) => {
    return `${session} ${type}: ${body}`
  })
}

export function openDelegation({
  knownWorkers = [],
  messaged = [],
  ...workers
}: OpenDelegationParams) {
  const lines: string[] = []
  const record = (
    { error, ...details }: Record<string, unknown>,
    message: string
  ) => {
    const reason = Error.isError(error) ? ` ${error.message}` : ''
    lines.push(`${message} ${JSON.stringify(details)}${reason}`)
  }
  const delegation = createDelegationIntake({
    linear: createLinearAppApi(APP_CREDENTIALS),
    workers: {
      ...workers,
      readWorkers: async () => {
        return knownWorkers
      },
      messageWorker: async ({ threadId, sender, inputId, message }) => {
        messaged.push({ threadId, sender: sender.id, inputId, message })
      }
    },
    allowedStarters: [TEST_STARTER.id],
    repositoryLabels: INTAKE.repositoryLabels,
    pollIntervalMs: INTAKE.pollIntervalMs,
    logger: { info: record, error: record }
  })

  return { delegation, lines }
}
