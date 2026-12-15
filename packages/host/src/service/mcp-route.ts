import { createHash } from 'node:crypto'
import { mcpServerCard } from '@workcell/core'
import type { HttpRoute } from './http-layer.ts'

const MCP_PATH = '/mcp'

const SERVER_CARD_PATH = `${MCP_PATH}/server-card`

const CARD_TYPE = 'application/mcp-server-card+json'

const NOT_MODIFIED = 304

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const JSON_RPC_INVALID_REQUEST = -32600

type McpRouteParams = {
  mcpServer: { fetch: (request: Request) => Promise<Response> }
}

function serverCardResponse(request: Request) {
  const body = JSON.stringify(mcpServerCard(new URL(MCP_PATH, request.url)))
  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET',
    'access-control-allow-headers': 'Content-Type, If-None-Match',
    'access-control-expose-headers': 'ETag',
    'cache-control': 'public, max-age=3600',
    etag
  }

  return request.headers.get('if-none-match') === etag
    ? new Response(null, { status: NOT_MODIFIED, headers })
    : new Response(body, {
        headers: { ...headers, 'content-type': CARD_TYPE }
      })
}

function isForeignOrigin(request: Request) {
  const origin = request.headers.get('origin')

  return origin !== null && origin !== new URL(request.url).origin
}

function foreignOriginResponse() {
  return Response.json(
    {
      jsonrpc: '2.0',
      error: {
        code: JSON_RPC_INVALID_REQUEST,
        message:
          'This MCP server takes no request from a web page of another origin. Call it from an MCP client.'
      }
    },
    { status: FORBIDDEN }
  )
}

export function mcpRoute({ mcpServer }: McpRouteParams): HttpRoute {
  return {
    path: MCP_PATH,
    fetch: (request) => {
      if (new URL(request.url).pathname === SERVER_CARD_PATH) {
        return serverCardResponse(request)
      }

      if (isForeignOrigin(request)) {
        return foreignOriginResponse()
      }

      if (!request.headers.has('authorization')) {
        return new Response(null, {
          status: UNAUTHORIZED,
          headers: { 'www-authenticate': 'Bearer' }
        })
      }

      return mcpServer.fetch(request)
    }
  }
}
