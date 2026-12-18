import type Dockerode from 'dockerode'

const MOST_PROCESSES = 4096

export const LOCKED_CONTAINER = {
  CapDrop: ['ALL'],
  SecurityOpt: ['no-new-privileges'],
  PidsLimit: MOST_PROCESSES
} satisfies Dockerode.HostConfig

const ROOT_USERS = new Set(['', 'root', '0'])

export function isRoot(user: string) {
  const [name = ''] = user.split(':')

  return ROOT_USERS.has(name)
}

type IsLockedParams = {
  Config: { User: string }
  HostConfig: {
    CapDrop?: readonly string[] | null
    SecurityOpt?: readonly string[] | null
    PidsLimit?: number | null
  }
  Mounts: readonly unknown[]
}

export function isLocked({ Config, HostConfig, Mounts }: IsLockedParams) {
  const { CapDrop, SecurityOpt, PidsLimit } = HostConfig

  return (
    !isRoot(Config.User) &&
    Mounts.length === 0 &&
    PidsLimit === LOCKED_CONTAINER.PidsLimit &&
    LOCKED_CONTAINER.CapDrop.every((capability) => {
      return CapDrop?.includes(capability)
    }) &&
    LOCKED_CONTAINER.SecurityOpt.every((option) => {
      return SecurityOpt?.includes(option)
    })
  )
}
