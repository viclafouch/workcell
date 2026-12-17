import type { WorkerIdentity } from '#/server/console-context.ts'

export const iconUrlOf = (
  identities: readonly WorkerIdentity[] | undefined,
  name: string
) => {
  return identities?.find((identity) => {
    return identity.name === name
  })?.iconUrl
}
