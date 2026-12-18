import { randomUUIDv7 } from 'node:crypto'
import Dockerode from 'dockerode'
import { z } from 'zod'
import type { SandboxDefinition } from '@tanstack/ai-sandbox'
import type { Prebuild } from '@workcell/core'
import { hasStatus, isNotFound } from './docker-errors.ts'
import { findImage, inspectImage } from './proxied-docker-sandbox.ts'

const BASE_IMAGE_LABEL = 'workcell.base-image'

const SETUP_LABEL = 'workcell.image-setup'

const VERSION_LABEL = 'workcell.image-version'

const REFRESHES_LABEL = 'workcell.image-refreshes'

const IMAGE_THREAD = 'workcell/sandbox-image'

const IMAGE_CONTEXT = { threadId: IMAGE_THREAD, runId: IMAGE_THREAD }

const CONFLICT_STATUS = 409

const MAX_REFRESHES = 10

type EnsureSandboxImageParams = {
  tag: string
  baseImage: string
  build: SandboxDefinition
  refresh: SandboxDefinition
  version: string
  maxRefreshes: number
  logger: {
    info: (details: Record<string, unknown>, message: string) => void
  }
  signal?: AbortSignal
}

async function removeImage(docker: Dockerode, id: string) {
  try {
    await docker.getImage(id).remove()
  } catch (error) {
    if (!isNotFound(error) && !hasStatus(error, CONFLICT_STATUS)) {
      throw error
    }
  }
}

const writtenContainersSchema = z.tuple([
  z.object({ SizeRw: z.number().default(0) })
])

async function writtenBytesOf(docker: Dockerode, id: string) {
  const [{ SizeRw }] = writtenContainersSchema.parse(
    await docker.listContainers({ size: true, filters: { id: [id] } })
  )

  return SizeRw
}

type ImageCommit = {
  sandbox: SandboxDefinition
  tag: string
  labels: Readonly<Record<string, string>>
  signal: AbortSignal | undefined
}

async function commitSetup(
  docker: Dockerode,
  { sandbox, tag, labels, signal }: ImageCommit
) {
  const handle = await sandbox.ensure({
    threadId: `${IMAGE_THREAD}/${randomUUIDv7()}`,
    runId: randomUUIDv7(),
    signal
  })

  try {
    const layerBytes = await writtenBytesOf(docker, handle.id)
    await docker.getContainer(handle.id).commit({
      repo: tag,
      changes: `LABEL ${Object.entries(labels)
        .map(([name, value]) => {
          return `${name}=${value}`
        })
        .join(' ')}`
    })

    return layerBytes
  } finally {
    await sandbox.provider.destroy({ id: handle.id })
  }
}

function setupKeyOf({
  build,
  refresh
}: Pick<EnsureSandboxImageParams, 'build' | 'refresh'>) {
  return [build, refresh]
    .map((sandbox) => {
      return sandbox.key(IMAGE_CONTEXT)
    })
    .join('+')
}

type NextImageParams = Pick<
  EnsureSandboxImageParams,
  'version' | 'maxRefreshes'
> & {
  labels: Readonly<Record<string, string>> | undefined
  baseImage: string
  setup: string
}

function nextImageOf({
  labels = {},
  baseImage,
  setup,
  version,
  maxRefreshes
}: NextImageParams) {
  const hasSameSetup =
    labels[BASE_IMAGE_LABEL] === baseImage && labels[SETUP_LABEL] === setup
  const refreshes = Number(labels[REFRESHES_LABEL])
  const isRefresh = hasSameSetup && refreshes < maxRefreshes
  const nextRefreshes = isRefresh ? refreshes + 1 : 0

  return {
    isCurrent: hasSameSetup && labels[VERSION_LABEL] === version,
    isRefresh,
    refreshes: nextRefreshes,
    labels: {
      [BASE_IMAGE_LABEL]: baseImage,
      [SETUP_LABEL]: setup,
      [VERSION_LABEL]: version,
      [REFRESHES_LABEL]: String(nextRefreshes)
    }
  }
}

async function ensureSandboxImage({
  tag,
  baseImage,
  build,
  refresh,
  version,
  maxRefreshes,
  signal,
  logger
}: EnsureSandboxImageParams) {
  const docker = new Dockerode()
  const [base, current] = await Promise.all([
    findImage(docker, baseImage),
    inspectImage(docker, tag)
  ])
  const next = nextImageOf({
    labels: current?.Config.Labels,
    baseImage: base.Id,
    setup: setupKeyOf({ build, refresh }),
    version,
    maxRefreshes
  })

  if (next.isCurrent) {
    return
  }

  const layerBytes = await commitSetup(docker, {
    sandbox: next.isRefresh ? refresh : build,
    tag,
    signal,
    labels: next.labels
  })
  logger.info(
    { tag, version, refreshes: next.refreshes, layerBytes },
    next.isRefresh ? 'sandbox image refreshed' : 'sandbox image built'
  )

  if (current !== null) {
    await removeImage(docker, current.Id)
  }
}

type DockerPrebuildParams = Omit<
  EnsureSandboxImageParams,
  'version' | 'maxRefreshes' | 'signal'
> &
  Pick<Prebuild, 'version'> & { maxRefreshes?: number }

export function dockerPrebuild({
  version,
  maxRefreshes = MAX_REFRESHES,
  ...image
}: DockerPrebuildParams): Prebuild {
  return {
    version,
    ensure: async (current, signal) => {
      await ensureSandboxImage({
        ...image,
        version: current,
        maxRefreshes,
        signal
      })
    }
  }
}
