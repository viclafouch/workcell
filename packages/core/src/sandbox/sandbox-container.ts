import type Dockerode from 'dockerode'
import { EGRESS_LABEL } from './egress/sandbox-relay.ts'

export const WORKDIR = '/workspace'

export const SANDBOX_LABEL = 'workcell.sandbox'

export const HOST_LABEL = 'workcell.host'

const BYTES_PER_GIBIBYTE = 1_073_741_824

const GIT_STALL_ENV = {
  GIT_HTTP_LOW_SPEED_LIMIT: '1000',
  GIT_HTTP_LOW_SPEED_TIME: '60'
}

export type CacheVolume = { name: string; mountPath: string }

type SandboxContainerDefinitionParams = {
  key: string
  host: string
  memoryGib: number
  image: string
  keepAliveCommand: string[]
  sandboxEnv: Readonly<Record<string, string>>
  labels: Readonly<Record<string, string>>
  cacheVolumes: readonly CacheVolume[]
  egressName: string
  dnsAddress: string
}

export function toMounts(
  cacheVolumes: readonly CacheVolume[]
): Dockerode.MountSettings[] {
  return cacheVolumes.map(({ name, mountPath }) => {
    return { Type: 'volume', Source: name, Target: mountPath }
  })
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
  cacheVolumes,
  egressName,
  dnsAddress
}: SandboxContainerDefinitionParams): Dockerode.ContainerCreateOptions {
  const memoryBytes = memoryGib * BYTES_PER_GIBIBYTE

  return {
    Image: image,
    Cmd: keepAliveCommand,
    WorkingDir: WORKDIR,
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
      Mounts: toMounts(cacheVolumes)
    }
  }
}
