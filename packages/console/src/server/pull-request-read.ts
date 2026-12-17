import type { PullRequestDetails, PullRequests } from '@workcell/core'
import type { ConsoleContext } from './console-context.ts'

export type PullRequestRead =
  | { pullRequest: PullRequestDetails | null }
  | { failure: string }

type SharedRead<Value> = {
  revision: string | undefined
  value: Promise<Value>
}

const sharedReads = <Value>(read: (url: string) => Promise<Value>) => {
  const latest = new Map<string, SharedRead<Value>>()

  const readForgettingFailures = async (
    url: string,
    revision: string | undefined
  ) => {
    try {
      return await read(url)
    } catch (error) {
      if (latest.get(url)?.revision === revision) {
        latest.delete(url)
      }

      throw error
    }
  }

  return (url: string, revision: string | undefined) => {
    const known = latest.get(url)

    if (known !== undefined && known.revision === revision) {
      return known.value
    }

    const value = readForgettingFailures(url, revision)
    latest.set(url, { revision, value })

    return value
  }
}

const readsBySource = new WeakMap<
  PullRequests,
  {
    read: ReturnType<typeof sharedReads<PullRequestDetails | null>>
    diff: ReturnType<typeof sharedReads<string | null>>
  }
>()

const readsOf = (pullRequests: PullRequests) => {
  return readsBySource.getOrInsertComputed(pullRequests, ({ read, diff }) => {
    return { read: sharedReads(read), diff: sharedReads(diff) }
  })
}

export const readPullRequest = async (
  { pullRequests, logger }: Pick<ConsoleContext, 'pullRequests' | 'logger'>,
  url: string,
  revision: string | undefined
): Promise<PullRequestRead | null> => {
  if (pullRequests === undefined) {
    return null
  }

  try {
    return { pullRequest: await readsOf(pullRequests).read(url, revision) }
  } catch (error) {
    logger.error(
      { error, pullRequest: url },
      'The code host gave no pull request.'
    )

    return { failure: Error.isError(error) ? error.message : String(error) }
  }
}

export const readPullRequestDiff = (
  { pullRequests }: Pick<ConsoleContext, 'pullRequests'>,
  url: string,
  revision: string | undefined
) => {
  return pullRequests === undefined
    ? null
    : readsOf(pullRequests).diff(url, revision)
}
