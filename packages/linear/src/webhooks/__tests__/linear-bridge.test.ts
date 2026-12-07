import { createHmac, randomUUIDv7 } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPersistence } from '@tanstack/ai-persistence'
import type { EventTriggers } from '@workcell/core'
import { openWebhookBridgeBench } from '@workcell/core/testing'
import {
  APP_TICKET,
  fakeLinear,
  network,
  openPoller,
  recordStarts,
  resetFakeLinear,
  type StartedWorker,
  TODO
} from '#/__tests__/fake-linear.ts'
import { linearWebhookBridge } from '#/webhooks/linear-bridge.ts'

const WEBHOOK_SECRET = 'linear-webhook-secret'

const SENT_AT = Date.parse('2026-12-07T10:00:00Z')

const NO_CONTENT = 204

const UNAUTHORIZED = 401

type IssueUpdateParams = {
  identifier: string
  labels: readonly string[]
  labelsBefore?: readonly string[]
  deliveryId?: string
  secret?: string
}

function labelOf(name: string) {
  return { id: `label-${name}`, name, color: '#0e8a16' }
}

function issueUpdate({
  identifier,
  labels,
  labelsBefore = [],
  deliveryId = randomUUIDv7(),
  secret = WEBHOOK_SECRET
}: IssueUpdateParams) {
  const body = JSON.stringify({
    action: 'update',
    type: 'Issue',
    data: {
      id: `issue-${identifier}`,
      identifier,
      labelIds: labels.map((name) => {
        return labelOf(name).id
      }),
      labels: labels.map(labelOf)
    },
    updatedFrom: {
      labelIds: labelsBefore.map((name) => {
        return labelOf(name).id
      })
    },
    webhookTimestamp: SENT_AT
  })

  return new Request('http://127.0.0.1/webhooks/linear', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'linear-event': 'Issue',
      'linear-delivery': deliveryId,
      'linear-signature': createHmac('sha256', secret)
        .update(body)
        .digest('hex')
    },
    body
  })
}

function openBridge(triggers: EventTriggers) {
  return openWebhookBridgeBench({
    bridge: linearWebhookBridge({ secret: WEBHOOK_SECRET }),
    triggers,
    persistence: memoryPersistence()
  })
}

describe('the Linear bridge', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    resetFakeLinear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(SENT_AT)
  })

  it('starts the worker of a ticket that gets the ready label, once, when Linear sends the same delivery again', async () => {
    fakeLinear.tickets = [
      { identifier: 'TASK-1', labels: APP_TICKET, state: TODO }
    ]
    const started: StartedWorker[] = []
    const { poller } = openPoller(recordStarts(started))
    await using bridge = openBridge(poller.triggers)
    const deliveryId = randomUUIDv7()

    const answers = await Promise.all(
      [deliveryId, deliveryId].map(async (id) => {
        return bridge.route.fetch(
          issueUpdate({
            identifier: 'TASK-1',
            labels: APP_TICKET,
            labelsBefore: ['repo:app'],
            deliveryId: id
          })
        )
      })
    )

    expect(
      answers.map(({ status }) => {
        return status
      })
    ).toStrictEqual([NO_CONTENT, NO_CONTENT])
    expect(
      started.map(({ task }) => {
        return task.subject
      })
    ).toStrictEqual(['TASK-1'])
  })

  it('refuses and logs a delivery with a bad signature, and reads nothing', async () => {
    fakeLinear.tickets = [
      { identifier: 'TASK-1', labels: APP_TICKET, state: TODO }
    ]
    const started: StartedWorker[] = []
    const { poller } = openPoller(recordStarts(started))
    await using bridge = openBridge(poller.triggers)

    const refused = await bridge.route.fetch(
      issueUpdate({
        identifier: 'TASK-1',
        labels: APP_TICKET,
        secret: 'another-secret'
      })
    )

    expect(refused.status).toBe(UNAUTHORIZED)
    expect(started).toStrictEqual([])
    expect(fakeLinear.requests).toBe(0)
    expect(bridge.lines).toStrictEqual([
      expect.stringContaining('webhook delivery refused: its signature')
    ])
  })

  it('reads nothing for a change of a ticket that does not carry the ready label', async () => {
    const started: StartedWorker[] = []
    const { poller } = openPoller(recordStarts(started))
    await using bridge = openBridge(poller.triggers)

    const answer = await bridge.route.fetch(
      issueUpdate({ identifier: 'TASK-2', labels: ['bug'] })
    )

    expect(answer.status).toBe(NO_CONTENT)
    expect(fakeLinear.requests).toBe(0)
  })
})
