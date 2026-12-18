import type { Server as HttpServer } from 'node:http'
import { TLSSocket, type SecureContext } from 'node:tls'
import type { CertificateAuthority } from './certificates.ts'
import type { SandboxEgress } from './egress-policy.ts'
import type { Upstream, UpstreamOptions } from './upstream.ts'

type LogLine = (details: Record<string, unknown>, message: string) => void

export type CredentialProxyParams = {
  secrets: (name: string) => Promise<string>
  logger: { debug: LogLine; warn: LogLine }
  host?: string
  upstream?: UpstreamOptions
}

export type RegisteredSandbox = {
  egress: SandboxEgress
  authority: CertificateAuthority
  hostContexts: Map<string, Promise<SecureContext>>
}

export type TerminatedConnection = { sandboxId: string; serverName: string }

export type ProxyState = Pick<CredentialProxyParams, 'secrets' | 'logger'> & {
  upstream: Upstream
  sandboxes: Map<string, RegisteredSandbox>
  terminated: WeakMap<TLSSocket, TerminatedConnection>
  http: HttpServer
}
