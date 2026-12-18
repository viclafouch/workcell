import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import {
  createServer as createHttpServer,
  type Server as HttpServer
} from 'node:http'
import { createServer as createTlsServer, TLSSocket } from 'node:tls'
import { createCertificateAuthority, issueCertificate } from './certificates.ts'
import { serve } from './credential-exchange.ts'
import { reachableHosts, type SandboxEgress } from './egress-policy.ts'
import type { CredentialProxyParams, ProxyState } from './proxy-state.ts'
import { serveRelay } from './relayed-connection.ts'
import { createUpstream } from './upstream.ts'

const PROXY_SERVER_NAME = 'workcell-credential-proxy'

const LOOPBACK = '127.0.0.1'

export type SandboxRegistration = {
  id: string
  certificateAuthority: string
  relay: {
    hosts: readonly string[]
    serverName: string
    authority: string
    certificate: string
    privateKey: string
  }
}

type RegisterSandboxParams = { id: string; egress: SandboxEgress }

export type CredentialProxy = {
  port: number
  registerSandbox: (
    params: RegisterSandboxParams
  ) => Promise<SandboxRegistration>
  forgetSandbox: (id: string) => void
  close: () => Promise<void>
}

function listeningPort(address: ReturnType<HttpServer['address']>) {
  if (address === null || typeof address === 'string') {
    throw new Error('The credential proxy listens on no TCP port.')
  }

  return address.port
}

function createProxyHttpServer(state: Omit<ProxyState, 'http'>) {
  const proxyState: ProxyState = {
    ...state,
    http: createHttpServer((request, response) => {
      const connection =
        request.socket instanceof TLSSocket
          ? state.terminated.get(request.socket)
          : undefined

      if (connection === undefined) {
        response.destroy()

        return
      }

      void serve(proxyState, { request, response }, connection)
    })
  }

  return proxyState
}

export async function startCredentialProxy({
  secrets,
  logger,
  host = LOOPBACK,
  upstream: upstreamOptions = {}
}: CredentialProxyParams): Promise<CredentialProxy> {
  const relayAuthority = await createCertificateAuthority(
    'Workcell relay authority'
  )
  const listenerCertificate = await issueCertificate(relayAuthority, {
    commonName: PROXY_SERVER_NAME,
    dnsNames: [PROXY_SERVER_NAME],
    usage: 'server'
  })
  const relaySockets = new Set<TLSSocket>()
  const state = createProxyHttpServer({
    secrets,
    logger,
    upstream: createUpstream(upstreamOptions),
    sandboxes: new Map(),
    terminated: new WeakMap()
  })
  const listener = createTlsServer(
    {
      cert: listenerCertificate.certificate,
      key: listenerCertificate.privateKey,
      ca: [relayAuthority.certificate],
      requestCert: true,
      rejectUnauthorized: true
    },
    (socket) => {
      relaySockets.add(socket)
      socket.once('close', () => {
        relaySockets.delete(socket)
      })
      void serveRelay(state, socket)
    }
  )
  listener.listen(0, host)
  await once(listener, 'listening')

  return {
    port: listeningPort(listener.address()),
    registerSandbox: async ({ id, egress }) => {
      const [authority, relayCertificate] = await Promise.all([
        createCertificateAuthority(`Workcell sandbox ${randomUUID()}`),
        issueCertificate(relayAuthority, {
          commonName: id,
          dnsNames: [],
          usage: 'client'
        })
      ])
      state.sandboxes.set(id, { egress, authority, hostContexts: new Map() })

      return {
        id,
        certificateAuthority: authority.certificate,
        relay: {
          hosts: reachableHosts(egress),
          serverName: PROXY_SERVER_NAME,
          authority: relayAuthority.certificate,
          certificate: relayCertificate.certificate,
          privateKey: relayCertificate.privateKey
        }
      }
    },
    forgetSandbox: (id) => {
      state.sandboxes.delete(id)
    },
    close: async () => {
      listener.close()

      for (const socket of relaySockets) {
        socket.destroy()
      }

      await Promise.all([once(listener, 'close'), state.upstream.close()])
    }
  }
}
