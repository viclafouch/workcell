import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse
} from 'node:http'
import { PassThrough, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  decideEgressRequest,
  resolvedTarget,
  type CredentialRule
} from './egress-policy.ts'
import type { ProxyState, TerminatedConnection } from './proxy-state.ts'
import { relayBody } from './request-body.ts'

const FORBIDDEN_STATUS = 403

const BAD_GATEWAY_STATUS = 502

const CREDENTIAL_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'x-api-key'
])

const CONNECTION_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'te',
  'upgrade',
  'expect'
])

type RequestDetails = {
  sandboxId: string
  host: string
  method: string | undefined
}

type Exchange = { request: IncomingMessage; response: ServerResponse }

type Refusal = { details: RequestDetails; reason: string }

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function answerBadGateway(response: ServerResponse) {
  if (response.headersSent) {
    response.destroy()
  } else {
    response.writeHead(BAD_GATEWAY_STATUS, { 'content-length': 0 }).end()
  }
}

function endToEndHeaders(
  incoming: IncomingHttpHeaders,
  dropped: ReadonlySet<string>
): IncomingHttpHeaders {
  return Object.fromEntries(
    Object.entries(incoming).filter(([name]) => {
      return !dropped.has(name)
    })
  )
}

const DROPPED_REQUEST_HEADERS = new Set([
  ...CREDENTIAL_HEADERS,
  ...CONNECTION_HEADERS
])

function refuse(
  { logger }: Pick<ProxyState, 'logger'>,
  response: ServerResponse,
  { details, reason }: Refusal
) {
  logger.warn({ ...details, reason }, 'egress request refused')

  if (response.headersSent) {
    response.destroy()

    return
  }

  const message = `${reason}\n`
  response
    .writeHead(FORBIDDEN_STATUS, {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': Buffer.byteLength(message)
    })
    .end(message)
}

async function filledHeaders(
  state: Pick<ProxyState, 'secrets' | 'logger'>,
  { request, response }: Exchange,
  { details, rule }: { details: RequestDetails; rule: CredentialRule | null }
) {
  const headers = endToEndHeaders(request.headers, DROPPED_REQUEST_HEADERS)

  if (rule === null) {
    return headers
  }

  try {
    headers[rule.header] = rule.value(await state.secrets(rule.secret))

    return headers
  } catch (error) {
    state.logger.warn(
      { ...details, secret: rule.secret, error: errorMessage(error) },
      'egress secret lookup failed'
    )
    answerBadGateway(response)

    return null
  }
}

type UpstreamRequest = {
  details: RequestDetails
  path: string
  headers: IncomingHttpHeaders
  body: Buffer | Readable | null
}

async function sendUpstream(
  state: ProxyState,
  { request, response }: Exchange,
  { details, path, headers, body }: UpstreamRequest
) {
  try {
    return await state.upstream.send({
      serverName: details.host,
      method: request.method ?? 'GET',
      path,
      headers,
      body,
      signal: request.signal
    })
  } catch (error) {
    if (!response.writableEnded && !request.signal.aborted) {
      state.logger.warn(
        { ...details, error: errorMessage(error) },
        'egress upstream failed'
      )
      answerBadGateway(response)
    }

    return null
  }
}

async function answerFromUpstream(
  state: ProxyState,
  exchange: Exchange,
  upstreamRequest: UpstreamRequest
) {
  const answer = await sendUpstream(state, exchange, upstreamRequest)

  if (answer === null) {
    return
  }

  const { response } = exchange
  response.writeHead(
    answer.statusCode,
    endToEndHeaders(answer.headers, CONNECTION_HEADERS)
  )

  try {
    await pipeline(answer.body, response)
  } catch {
    response.destroy()
  }
}

async function forward(
  state: ProxyState,
  exchange: Exchange,
  { sandboxId, serverName }: TerminatedConnection
) {
  const { request, response } = exchange
  const sandbox = state.sandboxes.get(sandboxId)

  if (sandbox === undefined) {
    response.destroy()

    return
  }

  const details = { sandboxId, host: serverName, method: request.method }
  const path = resolvedTarget(request.url ?? '/')

  if (path === null) {
    refuse(state, response, {
      details,
      reason: 'The request target is not a plain path of its host.'
    })

    return
  }

  const decision = decideEgressRequest(sandbox.egress, {
    method: request.method ?? '',
    serverName,
    url: path,
    headers: request.headers
  })

  if (decision.action === 'refuse') {
    refuse(state, response, { details, reason: decision.reason })

    return
  }

  const headers = await filledHeaders(state, exchange, {
    details,
    rule: decision.action === 'fill' ? decision.rule : null
  })

  if (headers === null) {
    return
  }

  const refusedSecret = await relayBody({
    request,
    egress: sandbox.egress,
    sendStreamed: () => {
      const streamed = new PassThrough()
      void answerFromUpstream(state, exchange, {
        details,
        path,
        headers,
        body: streamed
      })

      return streamed
    },
    sendWhole: (whole) => {
      void answerFromUpstream(state, exchange, {
        details,
        path,
        headers,
        body: whole.length === 0 ? null : whole
      })
    }
  })

  if (refusedSecret !== null) {
    refuse(state, response, {
      details,
      reason: `The request carries the placeholder of ${refusedSecret} in its body.`
    })
  }
}

export async function serve(
  state: ProxyState,
  exchange: Exchange,
  connection: TerminatedConnection
) {
  try {
    await forward(state, exchange, connection)
  } catch (error) {
    state.logger.warn(
      {
        sandboxId: connection.sandboxId,
        host: connection.serverName,
        error: errorMessage(error)
      },
      'egress request failed'
    )
    answerBadGateway(exchange.response)
  }
}
