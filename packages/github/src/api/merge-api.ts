import { z } from 'zod'
import { RequestError } from '@octokit/request-error'
import type { Endpoints } from '@octokit/types'

const BAD_REQUEST_STATUS = 400

const FORBIDDEN_STATUS = 403

export const NOT_FOUND_STATUS = 404

const CONFLICT_STATUS = 409

const UNPROCESSABLE_STATUS = 422

const MERGE_REFUSAL_STATUSES = new Set([
  BAD_REQUEST_STATUS,
  FORBIDDEN_STATUS,
  NOT_FOUND_STATUS,
  UNPROCESSABLE_STATUS
])

const errorMessageSchema = z.object({ message: z.string() })

const pendingMergeSchema = z.object({ details: z.object({ uuid: z.string() }) })

type AsyncMergeResult =
  Endpoints['PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge-async']['response']['data']

export type RequestMergeParams = {
  repository: string
  number: number
  sha: string
  mergeMethod?: 'merge' | 'squash' | 'rebase'
}

export type AsyncMerge =
  | { status: 'pending'; uuid: string | undefined }
  | { status: 'done' }
  | { status: 'refused'; cause: string }

export type ReadMergeParams = {
  repository: string
  number: number
  uuid: string
}

export function asyncMergeOf(result: AsyncMergeResult): AsyncMerge {
  switch (result.status) {
    case 'pending': {
      return { status: 'pending', uuid: result.details.uuid }
    }
    case 'failed': {
      return { status: 'refused', cause: result.details.message }
    }
    case 'merged':
    case 'enqueued': {
      return { status: 'done' }
    }
  }
}

function isRateLimited({ response }: RequestError) {
  const headers = response?.headers

  return (
    headers?.['retry-after'] !== undefined ||
    headers?.['x-ratelimit-remaining'] === '0'
  )
}

export function answerOfAFailedMerge(error: unknown): AsyncMerge | undefined {
  if (!(error instanceof RequestError) || isRateLimited(error)) {
    return
  }

  if (error.status === CONFLICT_STATUS) {
    const uuid = pendingMergeSchema.safeParse(error.response?.data).data
      ?.details.uuid

    return { status: 'pending', uuid }
  }

  return MERGE_REFUSAL_STATUSES.has(error.status)
    ? {
        status: 'refused',
        cause:
          errorMessageSchema.safeParse(error.response?.data).data?.message ??
          error.message
      }
    : undefined
}
