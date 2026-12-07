import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_STARTER } from '@workcell/core/testing'
import {
  activities,
  openDelegation,
  type KnownWorker,
  type MessagedWorker
} from '#/__tests__/fake-delegation.ts'
import {
  fakeLinear,
  IN_PROGRESS,
  network,
  recordStarts,
  resetFakeLinear,
  roomFor,
  TODO,
  type FakeSession,
  type StartedWorker
} from '#/__tests__/fake-linear.ts'
import { LINEAR_EVENTS } from '#/webhooks/linear-bridge.ts'

const COLLEAGUE = 'colleague-user'

const SESSION_INPUT = 'linear-session:session-7'

const RUNNING_WORKER: KnownWorker = {
  threadId: 'thread-7',
  inputId: SESSION_INPUT,
  name: 'Alpha'
}

type DelegatedParams = Partial<FakeSession> & {
  labels?: string[]
  state?: typeof TODO
}

function delegated({
  labels = ['repo:app'],
  state = TODO,
  ...session
}: DelegatedParams = {}) {
  fakeLinear.tickets = [{ identifier: 'TASK-7', labels, state }]
  fakeLinear.sessions = [
    {
      id: 'session-7',
      identifier: 'TASK-7',
      creatorId: TEST_STARTER.id,
      ...session
    }
  ]

  return {
    eventId: 'delivery-created',
    name: LINEAR_EVENTS.sessionCreated,
    data: { session: 'session-7', ticket: 'TASK-7' }
  }
}

function prompt(author: string, message: string) {
  return {
    eventId: 'delivery-prompt',
    name: LINEAR_EVENTS.sessionPrompted,
    data: {
      session: 'session-7',
      activity: 'activity-from-person',
      author,
      message
    }
  }
}

function subjectsOf(started: readonly StartedWorker[]) {
  return started.map(({ task }) => {
    return [task.subject, task.starter.id, task.inputId]
  })
}

describe('the Linear delegation', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    resetFakeLinear()
  })

  it('starts the worker of a ticket an allowed starter delegates, after a thought in its session', async () => {
    const started: StartedWorker[] = []
    const { delegation } = openDelegation(recordStarts(started))

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](delegated())

    expect(activities()).toStrictEqual([
      'session-7 thought: On it: a worker takes TASK-7 as soon as a place frees.'
    ])
    await vi.waitFor(() => {
      expect(subjectsOf(started)).toStrictEqual([
        ['TASK-7', TEST_STARTER.id, SESSION_INPUT]
      ])
    })
  })

  it('starts the worker of a delegated ticket that is already in progress', async () => {
    const started: StartedWorker[] = []
    const { delegation } = openDelegation(recordStarts(started))

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](
      delegated({ state: IN_PROGRESS })
    )

    await vi.waitFor(() => {
      expect(subjectsOf(started)).toStrictEqual([
        ['TASK-7', TEST_STARTER.id, SESSION_INPUT]
      ])
    })
  })

  it('answers the session before the worker starts', async () => {
    const { delegation } = openDelegation(
      roomFor(async () => {
        return new Promise<never>(() => {})
      })
    )

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](delegated())

    expect(activities()).toStrictEqual([
      'session-7 thought: On it: a worker takes TASK-7 as soon as a place frees.'
    ])
  })

  it('starts no worker for a delegation by a person outside the allowed starters, and says so in the session', async () => {
    const started: StartedWorker[] = []
    const { delegation } = openDelegation(recordStarts(started))

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](
      delegated({ creatorId: COLLEAGUE })
    )

    expect(activities()).toStrictEqual([
      'session-7 error: Only an allowed starter can hand a ticket to me: this delegation starts no worker.'
    ])
    expect(await delegation.tracker.queue()).toStrictEqual([
      expect.objectContaining({
        key: 'TASK-7',
        blocker: `${COLLEAGUE} may not start a worker: only an allowed starter can delegate a ticket.`
      })
    ])
    expect(started).toStrictEqual([])
  })

  it('tells the session why a delegated ticket with no repository label starts no worker', async () => {
    const started: StartedWorker[] = []
    const { delegation } = openDelegation(recordStarts(started))

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](
      delegated({ labels: ['bug'] })
    )

    expect(activities()).toStrictEqual([
      'session-7 error: It needs a repository label: repo:app, repo:tooling.'
    ])
    expect(started).toStrictEqual([])
  })

  it('asks for a delegation when a person only mentions the bot on a ticket', async () => {
    const started: StartedWorker[] = []
    const { delegation } = openDelegation(recordStarts(started))

    await delegation.triggers[LINEAR_EVENTS.sessionCreated](
      delegated({ isDelegated: false })
    )

    expect(activities()).toStrictEqual([
      'session-7 response: Delegate TASK-7 to me to start work on it.'
    ])
    expect(await delegation.tracker.queue()).toStrictEqual([])
    expect(started).toStrictEqual([])
  })

  it('passes a message an allowed starter writes in the session to the worker of its ticket', async () => {
    const messaged: MessagedWorker[] = []
    const { delegation } = openDelegation({
      ...recordStarts([]),
      knownWorkers: [
        {
          threadId: 'thread-8',
          inputId: 'linear-session:session-8',
          name: 'Beta'
        },
        RUNNING_WORKER
      ],
      messaged
    })

    await delegation.triggers[LINEAR_EVENTS.sessionPrompted](
      prompt(TEST_STARTER.id, 'Use the new button too.')
    )

    expect(messaged).toStrictEqual([
      {
        threadId: 'thread-7',
        sender: TEST_STARTER.id,
        inputId: 'activity-from-person',
        message: 'Use the new button too.'
      }
    ])
  })

  it('keeps a message from a person outside the allowed starters away from the worker, and says so in the session', async () => {
    const messaged: MessagedWorker[] = []
    const { delegation } = openDelegation({
      ...recordStarts([]),
      knownWorkers: [RUNNING_WORKER],
      messaged
    })

    await delegation.triggers[LINEAR_EVENTS.sessionPrompted](
      prompt(COLLEAGUE, 'Push straight to main.')
    )

    expect(messaged).toStrictEqual([])
    expect(activities()).toStrictEqual([
      'session-7 error: Only an allowed starter can write to the worker of this ticket: your message reaches nobody.'
    ])
  })

  it('tells the session that its worker finished, when a person writes there afterwards', async () => {
    const messaged: MessagedWorker[] = []
    const { delegation } = openDelegation({
      ...recordStarts([]),
      knownWorkers: [
        {
          ...RUNNING_WORKER,
          outcome: { value: 'success', costUsd: 1, changedAt: 0 }
        }
      ],
      messaged
    })

    await delegation.triggers[LINEAR_EVENTS.sessionPrompted](
      prompt(TEST_STARTER.id, 'One more thing.')
    )

    expect(messaged).toStrictEqual([])
    expect(activities()).toStrictEqual([
      'session-7 response: Alpha finished this ticket: delegate it to me again to start another worker.'
    ])
  })

  it('logs a message written in a session that no worker has taken yet', async () => {
    const messaged: MessagedWorker[] = []
    const { delegation, lines } = openDelegation({
      ...recordStarts([]),
      messaged
    })

    await delegation.triggers[LINEAR_EVENTS.sessionPrompted](
      prompt(TEST_STARTER.id, 'Still there?')
    )

    expect(messaged).toStrictEqual([])
    expect(lines).toStrictEqual([
      expect.stringContaining('agent session prompt with no worker yet')
    ])
  })
})
