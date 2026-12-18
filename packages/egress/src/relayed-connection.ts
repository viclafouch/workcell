import { createSecureContext, TLSSocket } from 'node:tls'
import { getExtensionData, readTlsClientHello } from 'read-tls-client-hello'
import { issueCertificate } from './certificates.ts'
import { errorMessage } from './credential-exchange.ts'
import { decideEgressConnection } from './egress-policy.ts'
import type { ProxyState, RegisteredSandbox } from './proxy-state.ts'
import { HTTPS_PORT } from './upstream.ts'

const CLIENT_HELLO_TIMEOUT_MS = 10_000

function hostContext(sandbox: RegisteredSandbox, serverName: string) {
  return sandbox.hostContexts.getOrInsertComputed(serverName, async () => {
    try {
      const { certificate, privateKey } = await issueCertificate(
        sandbox.authority,
        { commonName: serverName, dnsNames: [serverName], usage: 'server' }
      )

      return createSecureContext({ cert: certificate, key: privateKey })
    } catch (error) {
      sandbox.hostContexts.delete(serverName)
      throw error
    }
  })
}

async function readServerName(socket: TLSSocket) {
  socket.setTimeout(CLIENT_HELLO_TIMEOUT_MS, () => {
    socket.destroy()
  })

  try {
    const hello = await readTlsClientHello(socket)

    return getExtensionData(hello, 'sni')?.serverName ?? null
  } catch {
    return null
  } finally {
    socket.setTimeout(0)
  }
}

function passThrough(state: ProxyState, socket: TLSSocket, serverName: string) {
  const upstream = state.upstream.connect({
    host: serverName,
    port: HTTPS_PORT
  })
  upstream.on('error', () => {
    socket.destroy()
  })
  socket.on('error', () => {
    upstream.destroy()
  })
  upstream.once('close', () => {
    socket.destroy()
  })
  socket.once('close', () => {
    upstream.destroy()
  })
  socket.pipe(upstream).pipe(socket)
}

function sandboxOf(state: ProxyState, socket: TLSSocket) {
  const commonName = socket.getPeerCertificate().subject?.CN

  if (typeof commonName !== 'string') {
    return null
  }

  const sandbox = state.sandboxes.get(commonName)

  return sandbox === undefined ? null : { sandboxId: commonName, sandbox }
}

async function relay(state: ProxyState, socket: TLSSocket) {
  const registered = sandboxOf(state, socket)
  const serverName = registered === null ? null : await readServerName(socket)

  if (registered === null || serverName === null) {
    socket.destroy()

    return
  }

  const { sandboxId, sandbox } = registered
  const connection = decideEgressConnection(sandbox.egress, serverName)

  if (connection === 'refuse') {
    socket.destroy()

    return
  }

  if (connection === 'pass') {
    passThrough(state, socket, serverName)

    return
  }

  const secureSocket = new TLSSocket(socket, {
    isServer: true,
    secureContext: await hostContext(sandbox, serverName),
    ALPNProtocols: ['http/1.1']
  })
  state.terminated.set(secureSocket, { sandboxId, serverName })
  state.http.emit('connection', secureSocket)
}

export async function serveRelay(state: ProxyState, socket: TLSSocket) {
  try {
    await relay(state, socket)
  } catch (error) {
    state.logger.warn({ error: errorMessage(error) }, 'egress relay failed')
    socket.destroy()
  }
}
