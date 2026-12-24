import { randomUUIDv7 } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { IntakeWorkers } from '@workcell/core'
import { openIntakeWorkers } from '@workcell/core/testing'
import {
  fakeGithub,
  network,
  openIntake,
  resetFakeGithub
} from '#/issues/__tests__/fake-github-issues.ts'
import { githubDelivery, openGithubBridge } from './github-deliveries.ts'

const ISSUE = 12

const OTHER_REPOSITORY_ISSUE = 3

const NO_CONTENT = 204

const UNAUTHORIZED = 401

function labelled(repository: string, number: number, label = 'agent-ready') {
  return {
    action: 'labeled',
    label: { name: label },
    issue: { number },
    repository: { full_name: repository },
    sender: { login: 'ada' }
  }
}

function openBridge(workers: IntakeWorkers) {
  return openGithubBridge(openIntake(workers).intake.triggers)
}

describe('the GitHub bridge', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(resetFakeGithub)

  it('starts the worker of an issue a starter labels, once, when GitHub sends the same delivery again', async () => {
    fakeGithub.issues = [{ repository: 'acme/app', number: ISSUE }]
    const { workers, started } = openIntakeWorkers()
    await using bridge = openBridge(workers)
    const deliveryId = randomUUIDv7()

    const first = await bridge.route.fetch(
      githubDelivery({
        event: 'issues',
        payload: labelled('acme/app', ISSUE),
        deliveryId
      })
    )
    const again = await bridge.route.fetch(
      githubDelivery({
        event: 'issues',
        payload: labelled('acme/app', ISSUE),
        deliveryId
      })
    )

    expect([first.status, again.status]).toStrictEqual([NO_CONTENT, NO_CONTENT])
    expect(
      started.map(({ subject }) => {
        return subject
      })
    ).toStrictEqual(['acme/app#12'])
  })

  it('refuses and logs a delivery with a bad signature, and starts nothing', async () => {
    fakeGithub.issues = [{ repository: 'acme/app', number: ISSUE }]
    const { workers, started } = openIntakeWorkers()
    await using bridge = openBridge(workers)

    const refused = await bridge.route.fetch(
      githubDelivery({
        event: 'issues',
        payload: labelled('acme/app', ISSUE),
        secret: 'another-secret'
      })
    )

    expect(refused.status).toBe(UNAUTHORIZED)
    expect(started).toStrictEqual([])
    expect(fakeGithub.requests).toStrictEqual([])
    expect(bridge.lines).toStrictEqual([
      expect.stringContaining('webhook delivery refused: its signature')
    ])
  })

  it('takes nothing from a label other than the ready label, from a repository outside the project, or from a ping', async () => {
    fakeGithub.issues = [{ repository: 'acme/app', number: ISSUE }]
    const { workers, started } = openIntakeWorkers()
    await using bridge = openBridge(workers)

    const answers = await Promise.all([
      bridge.route.fetch(
        githubDelivery({
          event: 'issues',
          payload: labelled('acme/app', ISSUE, 'bug')
        })
      ),
      bridge.route.fetch(
        githubDelivery({
          event: 'issues',
          payload: labelled('other/app', OTHER_REPOSITORY_ISSUE)
        })
      ),
      bridge.route.fetch(
        githubDelivery({ event: 'ping', payload: { zen: 'Keep it simple.' } })
      )
    ])

    expect(
      answers.map(({ status }) => {
        return status
      })
    ).toStrictEqual([NO_CONTENT, NO_CONTENT, NO_CONTENT])
    expect(started).toStrictEqual([])
    expect(fakeGithub.requests).toStrictEqual([])
  })
})
