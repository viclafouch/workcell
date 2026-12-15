import { randomUUID } from 'node:crypto'
import Dockerode from 'dockerode'
import type {
  SandboxCapabilities,
  SandboxCreateInput,
  SandboxHandle,
  SandboxProvider
} from '@tanstack/ai-sandbox'
import { DOCKER_CAPS, DockerHandle } from '@tanstack/ai-sandbox-docker'
import { isNotFound } from './docker-errors.ts'
import type { CredentialProxy } from './egress/credential-proxy.ts'
import type { SandboxEgress } from './egress/egress-policy.ts'
import {
  configureRelay,
  createRelay,
  EGRESS_LABEL,
  ensureRelayRunning,
  HOST_GATEWAY_NAME,
  RELAY_IMAGE,
  relayAddress,
  removeRelay,
  trustEgressAuthority
} from './egress/sandbox-relay.ts'
import type { ListedSandbox } from './library-sandbox.ts'
import {
  HOST_LABEL,
  hostLabelOf,
  SANDBOX_LABEL,
  sandboxContainerDefinition,
  toMounts,
  WORKDIR,
  type CacheVolume
} from './sandbox-container.ts'

const AGENT_HOME = '/home/agent'
const UNNAMED_SANDBOX = 'unnamed'

const DEFAULT_KEEP_ALIVE_COMMAND = ['tail', '-f', '/dev/null']

const MS_PER_SECOND = 1000

const CAPABILITIES: SandboxCapabilities = {
  ...DOCKER_CAPS,
  snapshots: false,
  fork: false
}

type LogLine = (details: Record<string, unknown>, message: string) => void

export type ProxiedDockerSandboxParams = {
  host: string
  memoryGib: number
  image: string
  egress: SandboxEgress
  credentialProxy: Pick<
    CredentialProxy,
    'port' | 'registerSandbox' | 'forgetSandbox'
  >
  logger: { info: LogLine; warn: LogLine }
  prebuildImage?: string
  proxyHost?: string
  relayImage?: string
  keepAliveCommand?: string[]
  sandboxEnv?: Readonly<Record<string, string>>
  labels?: Readonly<Record<string, string>>
  cacheVolumes?: readonly CacheVolume[]
}

async function seedCacheVolumes(
  docker: Dockerode,
  image: string,
  cacheVolumes: readonly CacheVolume[]
) {
  if (cacheVolumes.length === 0) {
    return
  }

  const seed = await docker.createContainer({
    Image: image,
    NetworkDisabled: true,
    HostConfig: { Mounts: toMounts(cacheVolumes) }
  })
  await seed.remove({ force: true })
}

export async function inspectImage(docker: Dockerode, tag: string) {
  try {
    return await docker.getImage(tag).inspect()
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }

    throw error
  }
}

export async function findImage(docker: Dockerode, tag: string) {
  const image = await inspectImage(docker, tag)

  if (image === null) {
    throw new Error(
      `The Docker image ${tag} is missing: build it before the first sandbox.`
    )
  }

  return image
}

function refuseFork(): never {
  throw new Error('A proxied Docker sandbox does not fork.')
}

async function egressNameOf(container: Dockerode.Container) {
  const { Config } = await container.inspect()

  return Config.Labels[EGRESS_LABEL] ?? null
}

export async function destroyProxiedDockerSandbox(id: string) {
  const docker = new Dockerode()
  const container = docker.getContainer(id)
  let egressName: string | null = null

  try {
    egressName = await egressNameOf(container)
    await container.remove({ force: true, v: true })
  } catch (error) {
    if (!isNotFound(error)) {
      throw error
    }
  }

  if (egressName !== null) {
    await removeRelay(docker, egressName)
  }
}

function egressNameOfLabels(labels: Readonly<Record<string, string>>) {
  return labels[EGRESS_LABEL] ?? null
}

export function proxiedDockerSandbox({
  host,
  image,
  prebuildImage,
  egress,
  credentialProxy,
  proxyHost = HOST_GATEWAY_NAME,
  relayImage = RELAY_IMAGE,
  logger,
  keepAliveCommand = DEFAULT_KEEP_ALIVE_COMMAND,
  sandboxEnv = {},
  labels = {},
  cacheVolumes = [],
  memoryGib
}: ProxiedDockerSandboxParams): SandboxProvider & {
  list: () => Promise<ListedSandbox[]>
  prune: () => Promise<void>
} {
  const docker = new Dockerode()
  const startedAt = Temporal.Now.instant().epochMilliseconds
  const hostLabel = hostLabelOf(host)
  let seeding: Promise<void> | null = null

  async function seedOnce() {
    seeding ??= seedCacheVolumes(docker, image, cacheVolumes)
    const attempt = seeding

    try {
      await attempt
    } catch (error) {
      if (seeding === attempt) {
        seeding = null
      }

      throw error
    }
  }
  const teardownLogger = {
    warn: (message: string, meta: Record<string, unknown> = {}) => {
      logger.warn(meta, message)
    }
  }

  async function connectEgress(
    sandbox: Dockerode.Container,
    egressName: string
  ) {
    const relay = docker.getContainer(egressName)
    await ensureRelayRunning(relay)
    const registration = await credentialProxy.registerSandbox({
      id: sandbox.id,
      egress
    })
    await configureRelay({
      relay,
      egressName,
      registration,
      proxy: { host: proxyHost, port: credentialProxy.port }
    })
    await trustEgressAuthority(sandbox, registration.certificateAuthority)
  }

  async function removeSandbox(id: string, egressName: string | null) {
    credentialProxy.forgetSandbox(id)

    try {
      await docker.getContainer(id).remove({ force: true, v: true })
    } catch (error) {
      if (!isNotFound(error)) {
        throw error
      }
    }

    if (egressName !== null) {
      await removeRelay(docker, egressName)
    }

    logger.info({ sandboxId: id }, 'sandbox destroyed')
  }

  class ProxiedDockerHandle extends DockerHandle {
    override readonly capabilities = CAPABILITIES

    override async destroy() {
      const egressName = await egressNameOf(docker.getContainer(this.id))
      await super.destroy()
      await removeSandbox(this.id, egressName)
    }
  }

  async function toHandle(
    container: Dockerode.Container
  ): Promise<SandboxHandle> {
    const handle = new ProxiedDockerHandle({
      docker,
      container,
      workdir: WORKDIR,
      forkFactory: refuseFork,
      removeOnDestroy: true,
      logger: teardownLogger
    })
    await handle.env.set({ HOME: AGENT_HOME })

    return handle
  }

  async function imageToStart() {
    if (
      prebuildImage !== undefined &&
      (await inspectImage(docker, prebuildImage)) !== null
    ) {
      return prebuildImage
    }

    await findImage(docker, image)

    return image
  }

  async function startSandbox(key: string, startImage: string) {
    const egressName = `workcell-egress-${randomUUID()}`
    const relay = await createRelay(docker, {
      egressName,
      relayImage,
      labels: { [HOST_LABEL]: host }
    })

    const container = await docker.createContainer(
      sandboxContainerDefinition({
        key,
        host,
        memoryGib,
        image: startImage,
        keepAliveCommand,
        sandboxEnv,
        labels,
        cacheVolumes,
        egressName,
        dnsAddress: await relayAddress(relay, egressName)
      })
    )

    try {
      await container.start()
      await connectEgress(container, egressName)
    } catch (error) {
      await removeSandbox(container.id, egressName)
      throw error
    }

    return container
  }

  async function strayEgressNames() {
    const [containers, networks] = await Promise.all([
      docker.listContainers({
        all: true,
        filters: { label: [EGRESS_LABEL, hostLabel] }
      }),
      docker.listNetworks({ filters: { label: [EGRESS_LABEL, hostLabel] } })
    ])
    const held = new Set(
      containers.flatMap(({ Labels }) => {
        const egressName = egressNameOfLabels(Labels)

        return Labels[SANDBOX_LABEL] === undefined || egressName === null
          ? []
          : [egressName]
      })
    )
    const relays = containers.flatMap(({ Labels, Created }) => {
      const egressName = egressNameOfLabels(Labels)

      return Labels[SANDBOX_LABEL] === undefined &&
        egressName !== null &&
        Created * MS_PER_SECOND < startedAt
        ? [egressName]
        : []
    })
    const relayNetworks = networks.flatMap(({ Labels = {}, Created }) => {
      const egressName = egressNameOfLabels(Labels)

      return egressName !== null &&
        Temporal.Instant.from(Created).epochMilliseconds < startedAt
        ? [egressName]
        : []
    })

    return new Set([...relays, ...relayNetworks]).difference(held)
  }

  return {
    name: 'docker',
    capabilities: () => {
      return CAPABILITIES
    },
    create: async ({ id, env }: SandboxCreateInput) => {
      const startImage = await imageToStart()
      await seedOnce()
      const container = await startSandbox(id ?? UNNAMED_SANDBOX, startImage)
      logger.info(
        { sandboxId: container.id, image: startImage },
        'sandbox created'
      )
      const handle = await toHandle(container)

      if (env !== undefined) {
        await handle.env.set(env)
      }

      return handle
    },
    resume: async ({ id }) => {
      const container = docker.getContainer(id)

      try {
        const { State, Config } = await container.inspect()
        const egressName = Config.Labels[EGRESS_LABEL]

        if (egressName === undefined) {
          await removeSandbox(id, null)

          return null
        }

        if (!State.Running) {
          await container.start()
        }

        await connectEgress(container, egressName)
      } catch (error) {
        if (isNotFound(error)) {
          return null
        }

        throw error
      }

      logger.info({ sandboxId: id }, 'sandbox reattached')

      return toHandle(container)
    },
    list: async () => {
      const containers = await docker.listContainers({
        all: true,
        filters: { label: [SANDBOX_LABEL, hostLabel] }
      })

      return containers.map(({ Id, Labels, State }) => {
        return {
          id: Id,
          key: Labels[SANDBOX_LABEL] ?? UNNAMED_SANDBOX,
          isRunning: State === 'running'
        }
      })
    },
    prune: async () => {
      const stray = await strayEgressNames()
      await Promise.all(
        [...stray].map((egressName) => {
          return removeRelay(docker, egressName)
        })
      )

      if (stray.size > 0) {
        logger.info({ count: stray.size }, 'stray egress removed')
      }
    },
    destroy: async ({ id }) => {
      credentialProxy.forgetSandbox(id)
      await destroyProxiedDockerSandbox(id)
      logger.info({ sandboxId: id }, 'sandbox destroyed')
    }
  }
}
