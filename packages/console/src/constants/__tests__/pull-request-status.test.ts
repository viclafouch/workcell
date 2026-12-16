import { describe, expect, it } from 'vitest'
import { pullRequestVerdictOf } from '#/constants/pull-request-status.ts'

const NO_CHECKS = {
  pending: 0,
  success: 0,
  failure: 0,
  cancelled: 0,
  skipped: 0,
  neutral: 0
}

const QUEUED_ENTRY = {
  position: 27,
  state: 'queued' as const,
  enqueuedAt: '2026-12-16T14:25:15Z'
}

describe('the verdict of a pull request on its card', () => {
  it('says red as soon as one check failed, with no count, and that others still run', () => {
    expect(
      pullRequestVerdictOf({
        state: 'open',
        checkCounts: { ...NO_CHECKS, failure: 1, pending: 2, success: 42 }
      })
    ).toStrictEqual({
      stateKey: 'open',
      hasRunningChecks: true,
      signal: 'danger',
      label: 'Checks failed'
    })
  })

  it('gives its place once it waits in the merge queue', () => {
    expect(
      pullRequestVerdictOf({
        state: 'open',
        mergeQueueEntry: QUEUED_ENTRY,
        checkCounts: { ...NO_CHECKS, success: 47 }
      })
    ).toMatchObject({ stateKey: 'queued', label: 'Queued, 27th in line' })
  })
})
