import {
  createHarnessHost,
  type HarnessHostOptions
} from '@tanstack/ai-harness'
import { createEventIntake, type EventTriggers } from '#/events/event-intake.ts'
import {
  webhookBridgeRoute,
  type WebhookBridge
} from '#/events/webhook-bridge.ts'

type WebhookBridgeBenchParams = {
  bridge: WebhookBridge
  triggers: EventTriggers
  persistence: HarnessHostOptions['persistence']
}

export function openWebhookBridgeBench({
  bridge,
  triggers,
  persistence
}: WebhookBridgeBenchParams) {
  const lines: string[] = []
  const host = createHarnessHost({ persistence })
  const route = webhookBridgeRoute({
    bridge,
    intake: createEventIntake({
      host,
      triggers,
      logger: { info: () => {}, error: () => {} }
    }),
    logger: {
      error: (details, message) => {
        lines.push(`${message} ${JSON.stringify(details)}`)
      }
    }
  })

  return {
    route,
    lines,
    [Symbol.asyncDispose]: async () => {
      await host.close()
    }
  }
}
