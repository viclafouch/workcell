import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createLogger } from '#/logger.ts'
import { openHttpLayer } from '#/service/http-layer.ts'
import { mcpRoute } from '#/service/mcp-route.ts'

const OK = 200

const NOT_MODIFIED = 304

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const silentLogger = createLogger({ level: 'silent' })

const servedRequests: Request[] = []

const recordingServer = {
  fetch: async (request: Request) => {
    servedRequests.push(request)

    return Response.json({ served: true })
  }
}

async function openServedMcp() {
  return openHttpLayer({
    logger: silentLogger,
    operator: { port: 0, routes: [mcpRoute({ mcpServer: recordingServer })] }
  })
}

describe('the MCP route of the host', () => {
  it('serves the server card to anyone, with the endpoint it describes, cached and open to every origin', async () => {
    await using layer = await openServedMcp()

    const response = await fetch(new URL('/mcp/server-card', layer.operatorUrl))

    expect(response.status).toBe(OK)
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'application/mcp-server-card+json',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=3600'
    })
    await expect(response.json()).resolves.toMatchObject({
      name: 'workcell/host',
      remotes: [
        {
          type: 'streamable-http',
          url: new URL('/mcp', layer.operatorUrl).href
        }
      ]
    })
  })

  it('answers 304 to a client that holds the server card already', async () => {
    await using layer = await openServedMcp()
    const cardUrl = new URL('/mcp/server-card', layer.operatorUrl)
    const first = await fetch(cardUrl)
    await first.body?.cancel()

    const again = await fetch(cardUrl, {
      headers: { 'if-none-match': z.string().parse(first.headers.get('etag')) }
    })
    await again.body?.cancel()

    expect(again.status).toBe(NOT_MODIFIED)
  })

  it('refuses an MCP request with no token before it reaches the server, and passes one with a token', async () => {
    servedRequests.length = 0
    await using layer = await openServedMcp()
    const mcpUrl = new URL('/mcp', layer.operatorUrl)

    const anonymous = await fetch(mcpUrl, { method: 'POST', body: '{}' })
    await anonymous.body?.cancel()
    const withToken = await fetch(mcpUrl, {
      method: 'POST',
      body: '{}',
      headers: { authorization: 'Bearer some-token' }
    })

    expect(anonymous.status).toBe(UNAUTHORIZED)
    expect(anonymous.headers.get('www-authenticate')).toContain('Bearer')
    await expect(withToken.json()).resolves.toStrictEqual({ served: true })
    expect(servedRequests).toHaveLength(1)
  })

  it('refuses an MCP request from a web page of another origin, even with a token, and passes one from its own origin', async () => {
    servedRequests.length = 0
    await using layer = await openServedMcp()
    const mcpUrl = new URL('/mcp', layer.operatorUrl)
    const fromPage = (origin: string) => {
      return fetch(mcpUrl, {
        method: 'POST',
        body: '{}',
        headers: { authorization: 'Bearer some-token', origin }
      })
    }

    const foreign = await fromPage('https://evil.example')
    const own = await fromPage(mcpUrl.origin)
    await own.body?.cancel()

    expect(foreign.status).toBe(FORBIDDEN)
    await expect(foreign.json()).resolves.toMatchObject({
      jsonrpc: '2.0',
      error: { code: -32600 }
    })
    expect(servedRequests).toHaveLength(1)
  })
})
