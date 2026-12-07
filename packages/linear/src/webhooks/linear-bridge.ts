import { z } from 'zod'
import {
  LINEAR_WEBHOOK_SIGNATURE_HEADER,
  LinearWebhookClient,
  type EntityWebhookPayloadWithIssueData,
  type LinearWebhookPayload
} from '@linear/sdk/webhooks'
import type { TakenEvent, WebhookBridge } from '@workcell/core'

export const LINEAR_WEBHOOK_PATH = '/webhooks/linear'

export const LINEAR_EVENTS = {
  ticketLabelsChanged: 'linear.ticket.labels_changed'
} as const

export const LINEAR_WEBHOOK_SECRET_NAME = 'LINEAR_WEBHOOK_SECRET'

type LinearWebhookBridgeParams = { secret: string }

const labelsBeforeSchema = z.object({ labelIds: z.array(z.string()) })

function signatureOf(request: Request) {
  return request.headers.get(LINEAR_WEBHOOK_SIGNATURE_HEADER) ?? ''
}

function matchIsIssuePayload(
  payload: LinearWebhookPayload
): payload is EntityWebhookPayloadWithIssueData {
  return payload.type === 'Issue'
}

function labelsChangedOf(
  eventId: string,
  payload: LinearWebhookPayload
): TakenEvent | undefined {
  if (!matchIsIssuePayload(payload)) {
    return
  }

  const { action, data } = payload
  const updatedFrom: unknown = payload.updatedFrom
  const isLabelChange =
    action === 'create' ||
    (action === 'update' && labelsBeforeSchema.safeParse(updatedFrom).success)

  if (!isLabelChange) {
    return
  }

  return {
    eventId,
    name: LINEAR_EVENTS.ticketLabelsChanged,
    data: {
      ticket: data.identifier,
      labels: data.labels.map(({ name }) => {
        return name
      })
    }
  }
}

export function linearWebhookBridge({
  secret
}: LinearWebhookBridgeParams): WebhookBridge {
  const client = new LinearWebhookClient(secret)

  return {
    path: LINEAR_WEBHOOK_PATH,
    isSigned: (request, body) => {
      try {
        return client.verify(Buffer.from(body), signatureOf(request))
      } catch {
        return false
      }
    },
    eventOf: (request, body) => {
      const eventId = request.headers.get('linear-delivery')

      return eventId === null
        ? undefined
        : labelsChangedOf(
            eventId,
            client.parseData(Buffer.from(body), signatureOf(request))
          )
    }
  }
}
