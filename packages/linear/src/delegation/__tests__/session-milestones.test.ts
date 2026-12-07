import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ListedWorker, LiveWorker, WorkerChange } from '@workcell/core'
import { activities } from '#/__tests__/fake-delegation.ts'
import {
  APP_CREDENTIALS,
  fakeLinear,
  network,
  resetFakeLinear,
  revokeAppToken
} from '#/__tests__/fake-linear.ts'
import { createLinearAppApi } from '#/delegation/agent-session-api.ts'
import { linearSessionMilestones } from '#/delegation/session-milestones.ts'

const PULL_REQUEST = 'https://github.com/acme/app/pull/12'

const DELEGATED: LiveWorker = {
  threadId: 'worker-7',
  createdAt: 0,
  updatedAt: 0,
  name: 'Alpha',
  task: 'Take the Linear ticket TASK-7 to a pull request on acme/app.',
  subject: 'TASK-7',
  repository: 'acme/app',
  inputId: 'linear-session:session-7',
  liveStatus: 'running'
}

function status(worker: Partial<LiveWorker> = {}): WorkerChange {
  return { type: 'status', worker: { ...DELEGATED, ...worker } }
}

function finished(worker: Partial<ListedWorker>): WorkerChange {
  return { type: 'finished', worker: { ...DELEGATED, ...worker } }
}

function outcomeOf(
  value: 'success' | 'flawed' | 'blocked' | 'manual',
  cause?: string
) {
  return { value, cause, costUsd: 1, changedAt: 0 }
}

function openMilestones(
  metadataAtStart: Readonly<Record<string, unknown>> = {}
) {
  const metadata = new Map<string, Readonly<Record<string, unknown>>>([
    [DELEGATED.threadId, metadataAtStart]
  ])
  const onChange = linearSessionMilestones({
    linear: createLinearAppApi(APP_CREDENTIALS),
    updateWorker: async (update) => {
      metadata.set(update.threadId, {
        ...metadata.get(update.threadId),
        ...update.metadata
      })
    }
  })

  return {
    kept: () => {
      return metadata.get(DELEGATED.threadId) ?? {}
    },
    send: async (change: WorkerChange) => {
      const kept = metadata.get(change.worker.threadId)

      await onChange(
        change.type === 'status'
          ? { type: 'status', worker: { ...change.worker, ...kept } }
          : { type: 'finished', worker: { ...change.worker, ...kept } }
      )
    }
  }
}

describe('the milestones of a delegated worker', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    resetFakeLinear()
  })

  it('posts each milestone once in the agent session, from its start to its merge', async () => {
    const { send } = openMilestones()

    await send(status())
    await send(status())
    await send(status({ liveStatus: 'waiting' }))
    await send(status({ liveStatus: 'waiting' }))
    await send(status({ pullRequest: PULL_REQUEST }))
    await send(status({ pullRequest: PULL_REQUEST, liveStatus: 'idle' }))
    await send(
      finished({
        pullRequest: PULL_REQUEST,
        report: 'Merged #12: the login works.',
        outcome: outcomeOf('success')
      })
    )

    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      'session-7 elicitation: Alpha waits for an answer: write it in this session.',
      `session-7 thought: Alpha opened a pull request: ${PULL_REQUEST}`,
      'session-7 response: Merged #12: the login works.'
    ])
    expect(fakeLinear.sessionUrls).toStrictEqual([PULL_REQUEST])
  })

  it('posts a milestone once when two changes of its worker arrive at once', async () => {
    const { send } = openMilestones({ linearSessionPosts: ['started'] })

    await Promise.all([
      send(status({ pullRequest: PULL_REQUEST })),
      send(status({ pullRequest: PULL_REQUEST }))
    ])

    expect(activities()).toStrictEqual([
      `session-7 thought: Alpha opened a pull request: ${PULL_REQUEST}`
    ])
    expect(fakeLinear.sessionUrls).toStrictEqual([PULL_REQUEST])
  })

  it('tells the session why a worker stopped without a merge', async () => {
    const { send } = openMilestones()

    await send(status())
    await send(
      finished({
        outcome: outcomeOf('blocked', 'The repository refuses the push.')
      })
    )

    expect(activities().at(-1)).toBe(
      'session-7 error: Alpha stopped: The repository refuses the push.'
    )
  })

  it('posts nothing again after a host restart, from what the worker metadata keeps', async () => {
    const first = openMilestones()
    await first.send(status({ pullRequest: PULL_REQUEST }))

    const afterRestart = openMilestones(first.kept())
    await afterRestart.send(status({ pullRequest: PULL_REQUEST }))

    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      `session-7 thought: Alpha opened a pull request: ${PULL_REQUEST}`
    ])
  })

  it('posts the wait of a worker that already waits when the host restarts, once', async () => {
    const first = openMilestones()
    await first.send(status())

    const afterRestart = openMilestones(first.kept())
    await afterRestart.send(status({ liveStatus: 'waiting' }))
    await afterRestart.send(status({ liveStatus: 'waiting' }))

    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      'session-7 elicitation: Alpha waits for an answer: write it in this session.'
    ])
  })

  it('posts a new wait once the worker ran again after the answer', async () => {
    const { send } = openMilestones()

    await send(status({ liveStatus: 'waiting' }))
    await send(status({ liveStatus: 'running' }))
    await send(status({ liveStatus: 'waiting' }))

    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      'session-7 elicitation: Alpha waits for an answer: write it in this session.',
      'session-7 elicitation: Alpha waits for an answer: write it in this session.'
    ])
  })

  it('records the end of a worker, so a replay of its end posts nothing', async () => {
    const { send } = openMilestones()
    const end = finished({ outcome: outcomeOf('success') })

    await send(status())
    await send(end)
    await send(end)

    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      'session-7 response: Alpha finished.'
    ])
  })

  it('leaves alone a worker that no agent session started', async () => {
    const { send } = openMilestones()

    await send(status({ inputId: 'uuid-of-TASK-9' }))

    expect(fakeLinear.activities).toStrictEqual([])
    expect(fakeLinear.tokenRequests).toStrictEqual([])
  })

  it('asks Linear for the app token once, and again after Linear refuses it', async () => {
    const { send } = openMilestones()

    await send(status())
    await send(status({ liveStatus: 'waiting' }))
    revokeAppToken()
    await send(status({ pullRequest: PULL_REQUEST }))

    expect(fakeLinear.tokenRequests).toStrictEqual([
      'read,write,app:assignable,app:mentionable',
      'read,write,app:assignable,app:mentionable'
    ])
    expect(activities()).toStrictEqual([
      'session-7 thought: Alpha started on TASK-7.',
      'session-7 elicitation: Alpha waits for an answer: write it in this session.',
      `session-7 thought: Alpha opened a pull request: ${PULL_REQUEST}`
    ])
  })
})
