import { z } from 'zod'
import {
  LINEAR_WEBHOOK_SIGNATURE_HEADER,
  LinearWebhookClient,
  type AgentSessionEventWebhookPayload,
  type EntityWebhookPayloadWithIssueData,
  type LinearWebhookPayload
} from '@linear/sdk/webhooks'
import type { TakenEvent, WebhookBridge } from '@workcell/core'

export const LINEAR_WEBHOOK_PATH = '/webhooks/linear'

export const LINEAR_EVENTS = {
  ticketLabelsChanged: 'linear.ticket.labels_changed',
  sessionCreated: 'linear.session.created',
  sessionPrompted: 'linear.session.prompted'
} as const

export const LINEAR_WEBHOOK_SECRET_NAME = 'LINEAR_WEBHOOK_SECRET'

type LinearWebhookBridgeParams = { secret: string }

const labelsBeforeSchema = z.object({ labelIds: z.array(z.string()) })

const promptSchema = z.object({ body: z.string() })

function signatureOf(request: Request) {
  return request.headers.get(LINEAR_WEBHOOK_SIGNATURE_HEADER) ?? ''
}

function matchIsIssuePayload(
  payload: LinearWebhookPayload
): payload is EntityWebhookPayloadWithIssueData {
  return payload.type === 'Issue'
}

function matchIsSessionPayload(
  payload: LinearWebhookPayload
): payload is AgentSessionEventWebhookPayload {
  return payload.type === 'AgentSessionEvent'
}

function sessionEventOf(
  eventId: string,
  { action, agentSession, agentActivity }: AgentSessionEventWebhookPayload
): TakenEvent | undefined {
  const { id: session, issue } = agentSession

  if (action === 'created') {
    return {
      eventId,
      name: LINEAR_EVENTS.sessionCreated,
      data: { session, ...(issue && { ticket: issue.identifier }) }
    }
  }

  const prompt = promptSchema.safeParse(agentActivity?.content)

  if (
    action !== 'prompted' ||
    !prompt.success ||
    agentActivity === undefined ||
    agentActivity === null
  ) {
    return
  }

  return {
    eventId,
    name: LINEAR_EVENTS.sessionPrompted,
    data: {
      session,
      activity: agentActivity.id,
      author: agentActivity.userId,
      message: prompt.data.body
    }
  }
}

function eventOfPayload(eventId: string, payload: LinearWebhookPayload) {
  return matchIsSessionPayload(payload)
    ? sessionEventOf(eventId, payload)
    : labelsChangedOf(eventId, payload)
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
        : eventOfPayload(
            eventId,
            client.parseData(Buffer.from(body), signatureOf(request))
          )
    }
  }
}
