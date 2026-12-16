import { describe, expect, it } from 'vitest'
import type { WorkerView } from '@workcell/core'
import { pullRequestVerdictOf } from '#/constants/pull-request-status.ts'
import { nowLineOf } from '#/lib/worker-now.ts'

const NO_CHECKS = {
  pending: 0,
  success: 0,
  failure: 0,
  cancelled: 0,
  skipped: 0,
  neutral: 0
}

const ASLEEP: WorkerView = {
  threadId: 'thread-1',
  name: 'Alpha',
  repository: 'acme/app',
  topic: 'TASK-1',
  startedAt: 0,
  phase: 'idle',
  spentUsd: 0,
  waits: [],
  interventions: []
}

const openWith = (checks: Partial<typeof NO_CHECKS>) => {
  return pullRequestVerdictOf({
    state: 'open',
    checkCounts: { ...NO_CHECKS, ...checks }
  })
}

describe('the line of what a worker does now', () => {
  it('says the host wakes it once the checks still running end', () => {
    expect(nowLineOf(ASLEEP, openWith({ failure: 1, pending: 2 }))).toBe(
      'Checks failed while others still run. The host wakes it once they end.'
    )
  })

  it('says the host woke it, or asked a person, once every check ended', () => {
    expect(nowLineOf(ASLEEP, openWith({ failure: 1 }))).toBe(
      'Checks failed. The host woke it on them, or asked a person past its red rounds.'
    )
  })

  it('says nothing blocks a pull request that waits in the merge queue', () => {
    const queued = pullRequestVerdictOf({
      state: 'open',
      mergeQueueEntry: {
        position: 2,
        state: 'queued',
        enqueuedAt: '2026-12-16T14:25:15Z'
      },
      checkCounts: { ...NO_CHECKS, success: 3 }
    })

    expect(nowLineOf(ASLEEP, queued)).toBe(
      'Waits for the merge queue. Nothing blocks it.'
    )
  })

  it('tells a worker that waits for a free turn from one that sets up', () => {
    expect(nowLineOf({ ...ASLEEP, phase: 'queued' }, null)).toBe(
      'Its sandbox is ready. It waits for a free turn.'
    )
    expect(nowLineOf({ ...ASLEEP, phase: 'setup' }, null)).toBe(
      'Sets up its sandbox.'
    )
  })
})
