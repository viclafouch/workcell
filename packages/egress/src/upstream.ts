import { connect as netConnect, type Socket } from 'node:net'
import { Agent, buildConnector, type Dispatcher } from 'undici'

export const HTTPS_PORT = 443

const CONNECTIONS_PER_ORIGIN = 16

type UpstreamTarget = { host: string; port: number }

export type UpstreamOptions = {
  connect?: (target: UpstreamTarget) => Socket
  certificateAuthorities?: readonly string[]
}

type SendUpstreamParams = Pick<
  Dispatcher.RequestOptions,
  'method' | 'path' | 'headers' | 'body' | 'signal'
> & { serverName: string }

function connectDirectly({ host, port }: UpstreamTarget) {
  return netConnect({ host, port })
}

function upstreamConnector({
  connect,
  certificateAuthorities
}: UpstreamOptions): buildConnector.connector {
  const connectTls = buildConnector({
    ca:
      certificateAuthorities === undefined
        ? undefined
        : [...certificateAuthorities],
    allowH2: true,
    preferH2: true
  })

  if (connect === undefined) {
    return connectTls
  }

  // oxlint-disable-next-line promise/prefer-await-to-callbacks -- undici hands a connector a callback
  return (options, callback) => {
    const httpSocket = connect({
      host: options.hostname,
      port: Number(options.port) || HTTPS_PORT
    })
    const fail = (error: Error) => {
      // oxlint-disable-next-line promise/prefer-await-to-callbacks -- undici hands a connector a callback
      callback(error, null)
    }
    httpSocket.once('error', fail)
    httpSocket.once('connect', () => {
      httpSocket.off('error', fail)
      connectTls({ ...options, httpSocket }, callback)
    })
  }
}

export function createUpstream(options: UpstreamOptions) {
  const agent = new Agent({
    connections: CONNECTIONS_PER_ORIGIN,
    allowH2: true,
    connect: upstreamConnector(options)
  })

  return {
    connect: options.connect ?? connectDirectly,
    send: async ({ serverName, ...request }: SendUpstreamParams) => {
      return agent.request({ origin: `https://${serverName}`, ...request })
    },
    close: async () => {
      await agent.destroy()
    }
  }
}

export type Upstream = ReturnType<typeof createUpstream>
