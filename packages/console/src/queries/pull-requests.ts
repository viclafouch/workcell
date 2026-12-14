import {
  keepPreviousData,
  queryOptions,
  skipToken
} from '@tanstack/react-query'
import {
  getPullRequest,
  getPullRequestDiff
} from '#/server/pull-requests.functions.ts'

const pullRequestKey = (url: string | null, revision: string | undefined) => {
  return ['pull-request', url, revision ?? null] as const
}

export const getPullRequestQueryOpts = (
  url: string | undefined,
  revision: string | undefined
) => {
  return queryOptions({
    queryKey: pullRequestKey(url ?? null, revision),
    queryFn:
      url === undefined
        ? skipToken
        : () => {
            return getPullRequest({ data: { url, revision } })
          },
    staleTime: Infinity,
    placeholderData: keepPreviousData
  })
}

export const getPullRequestDiffQueryOpts = (
  url: string,
  revision: string | undefined
) => {
  return queryOptions({
    queryKey: [...pullRequestKey(url, revision), 'diff'],
    queryFn: () => {
      return getPullRequestDiff({ data: { url, revision } })
    },
    staleTime: Infinity,
    enabled: false
  })
}
