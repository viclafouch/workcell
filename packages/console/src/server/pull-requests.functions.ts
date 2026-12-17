import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { readPullRequest, readPullRequestDiff } from './pull-request-read.ts'

const pullRequestInputSchema = z.object({
  url: z.url(),
  revision: z.string().optional()
})

export const getPullRequest = createServerFn({ method: 'GET' })
  .validator(pullRequestInputSchema)
  .handler(({ context, data }) => {
    return readPullRequest(context, data.url, data.revision)
  })

export const getPullRequestDiff = createServerFn({ method: 'GET' })
  .validator(pullRequestInputSchema)
  .handler(({ context, data }) => {
    return readPullRequestDiff(context, data.url, data.revision)
  })
