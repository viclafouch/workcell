import type Dockerode from 'dockerode'
import { WORKSPACE_ROOT } from '@workcell/core'
import { LOCKED_CONTAINER } from './locked-container.ts'
import { EGRESS_LABEL } from './sandbox-relay.ts'

export const SANDBOX_LABEL = 'workcell.sandbox'

export const HOST_LABEL = 'workcell.host'

const BYTES_PER_GIBIBYTE = 1_073_741_824

const GIT_STALL_ENV = {
  GIT_HTTP_LOW_SPEED_LIMIT: '1000',
  GIT_HTTP_LOW_SPEED_TIME: '60'
}

type SandboxContainerDefinitionParams = {
  key: string
  host: string
  memoryGib: number
  image: string
  keepAliveCommand: string[]
  sandboxEnv: Readonly<Record<string, string>>
  labels: Readonly<Record<string, string>>
  egressName: string
  dnsAddress: string
}

export function hostLabelOf(host: string) {
  return `${HOST_LABEL}=${host}`
}

export function sandboxContainerDefinition({
  key,
  host,
  memoryGib,
  image,
  keepAliveCommand,
  sandboxEnv,
  labels,
  egressName,
  dnsAddress
}: SandboxContainerDefinitionParams): Dockerode.ContainerCreateOptions {
  const memoryBytes = memoryGib * BYTES_PER_GIBIBYTE

  return {
    Image: image,
    Cmd: keepAliveCommand,
    WorkingDir: WORKSPACE_ROOT,
    Env: Object.entries({
      ...GIT_STALL_ENV,
      ...sandboxEnv,
      NODE_USE_SYSTEM_CA: '1'
    }).map(([name, value]) => {
      return `${name}=${value}`
    }),
    Labels: {
      ...labels,
      [SANDBOX_LABEL]: key,
      [HOST_LABEL]: host,
      [EGRESS_LABEL]: egressName
    },
    HostConfig: {
      NetworkMode: egressName,
      Dns: [dnsAddress],
      Memory: memoryBytes,
      MemorySwap: memoryBytes,
      ...LOCKED_CONTAINER
    }
  }
}
