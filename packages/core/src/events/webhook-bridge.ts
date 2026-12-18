import { BodyTooLargeError, limitRequestBody } from 'srvx/body-limit'
import type { EventIntake, TakenEvent } from './event-intake.ts'

const LARGEST_DELIVERY_BYTES = 26_214_400

const HTTP = {
  noContent: 204,
  badRequest: 400,
  unauthorized: 401,
  methodNotAllowed: 405,
  contentTooLarge: 413,
  serviceUnavailable: 503
} as const

type LogLine = (details: Record<string, unknown>, message: string) => void

export type WebhookBridge = {
  path: `/${string}`
  isSigned: (request: Request, body: Uint8Array) => boolean
  eventOf: (request: Request, body: Uint8Array) => TakenEvent | undefined
}

type WebhookBridgeRouteParams = {
  bridge: WebhookBridge
  intake: Pick<EventIntake, 'take'>
  logger: { error: LogLine }
}

function empty(status: number, headers?: Record<string, string>) {
  return new Response(null, { status, headers })
}

async function deliveredBody(request: Request) {
  try {
    return await limitRequestBody(request, LARGEST_DELIVERY_BYTES).bytes()
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return null
    }

    throw error
  }
}

function eventOfDelivery(
  bridge: WebhookBridge,
  request: Request,
  body: Uint8Array
) {
  try {
    return { event: bridge.eventOf(request, body) }
  } catch {
    return null
  }
}

export function webhookBridgeRoute({
  bridge,
  intake,
  logger
}: WebhookBridgeRouteParams) {
  const { path } = bridge

  return {
    path,
    fetch: async (request: Request) => {
      if (request.method !== 'POST') {
        return empty(HTTP.methodNotAllowed, { allow: 'POST' })
      }

      const body = await deliveredBody(request)

      if (body === null) {
        return empty(HTTP.contentTooLarge)
      }

      if (!bridge.isSigned(request, body)) {
        logger.error(
          { path },
          'webhook delivery refused: its signature does not match the secret of the bridge'
        )

        return empty(HTTP.unauthorized)
      }

      const read = eventOfDelivery(bridge, request, body)

      if (read === null) {
        logger.error(
          { path },
          'webhook delivery refused: its body is not the payload the bridge reads'
        )

        return empty(HTTP.badRequest)
      }

      const { event } = read

      if (event === undefined) {
        return empty(HTTP.noContent)
      }

      try {
        await intake.take(event)
      } catch (error) {
        logger.error(
          { path, eventId: event.eventId, name: event.name, error },
          'webhook event not stored: the service sends it again'
        )

        return empty(HTTP.serviceUnavailable)
      }

      return empty(HTTP.noContent)
    }
  }
}
