import { createHmac, randomUUIDv7 } from 'node:crypto'
import { memoryPersistence } from '@tanstack/ai-persistence'
import type { EventTriggers } from '@workcell/core'
import { openWebhookBridgeBench } from '@workcell/core/testing'
import { githubWebhookBridge } from '#/webhooks/github-bridge.ts'

const WEBHOOK_SECRET = 'github-webhook-secret'

type DeliveryParams = {
  event: string
  payload: object
  deliveryId?: string
  secret?: string
}

export function githubDelivery({
  event,
  payload,
  deliveryId = randomUUIDv7(),
  secret = WEBHOOK_SECRET
}: DeliveryParams) {
  const body = JSON.stringify(payload)

  return new Request('http://127.0.0.1/webhooks/github', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-github-delivery': deliveryId,
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
    },
    body
  })
}

export function openGithubBridge(triggers: EventTriggers) {
  return openWebhookBridgeBench({
    bridge: githubWebhookBridge({ secret: WEBHOOK_SECRET }),
    triggers,
    persistence: memoryPersistence()
  })
}
