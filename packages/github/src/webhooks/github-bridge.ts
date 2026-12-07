import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { TakenEvent, WebhookBridge } from '@workcell/core'

export const GITHUB_WEBHOOK_PATH = '/webhooks/github'

export const GITHUB_EVENTS = {
  issueLabeled: 'github.issue.labeled',
  pullRequestChanged: 'github.pull_request.changed'
} as const

export const GITHUB_WEBHOOK_SECRET_NAME = 'GITHUB_WEBHOOK_SECRET'

const SIGNATURE_PREFIX = 'sha256='

const PULL_REQUEST_EVENTS = new Set([
  'check_suite',
  'merge_group',
  'pull_request',
  'pull_request_review',
  'pull_request_review_comment',
  'pull_request_review_thread',
  'push',
  'status'
])

const repositorySchema = z.object({ full_name: z.string() })

const labeledSchema = z.object({
  action: z.literal('labeled'),
  label: z.object({ name: z.string() }),
  issue: z.object({
    number: z.number(),
    pull_request: z.unknown().optional()
  }),
  repository: repositorySchema,
  sender: z.object({ login: z.string() })
})

const pullRequestCommentSchema = z.object({
  issue: z.object({ pull_request: z.object({}).loose() })
})

const changedSchema = z.object({ repository: repositorySchema })

type GithubWebhookBridgeParams = { secret: string }

function isSignedWith(
  secret: string,
  signature: string | null,
  body: Uint8Array
) {
  if (signature?.startsWith(SIGNATURE_PREFIX) !== true) {
    return false
  }

  const expected = Buffer.from(
    `${SIGNATURE_PREFIX}${createHmac('sha256', secret).update(body).digest('hex')}`
  )
  const sent = Buffer.from(signature)

  return sent.length === expected.length && timingSafeEqual(sent, expected)
}

function labelEventOf(eventId: string, payload: unknown) {
  const labeled = labeledSchema.safeParse(payload).data

  if (labeled === undefined || labeled.issue.pull_request !== undefined) {
    return
  }

  return {
    eventId,
    name: GITHUB_EVENTS.issueLabeled,
    data: {
      repository: labeled.repository.full_name,
      number: labeled.issue.number,
      label: labeled.label.name,
      sender: labeled.sender.login
    }
  }
}

function isPullRequestEvent(event: string, payload: unknown) {
  return (
    PULL_REQUEST_EVENTS.has(event) ||
    (event === 'issue_comment' &&
      pullRequestCommentSchema.safeParse(payload).success)
  )
}

export function githubWebhookBridge({
  secret
}: GithubWebhookBridgeParams): WebhookBridge {
  return {
    path: GITHUB_WEBHOOK_PATH,
    isSigned: (request, body) => {
      return isSignedWith(
        secret,
        request.headers.get('x-hub-signature-256'),
        body
      )
    },
    eventOf: (request, body): TakenEvent | undefined => {
      const event = request.headers.get('x-github-event') ?? ''
      const eventId = request.headers.get('x-github-delivery')

      if (eventId === null) {
        return undefined
      }

      const payload: unknown = JSON.parse(new TextDecoder().decode(body))

      if (event === 'issues') {
        return labelEventOf(eventId, payload)
      }

      const changed = changedSchema.safeParse(payload).data

      if (changed === undefined || !isPullRequestEvent(event, payload)) {
        return undefined
      }

      return {
        eventId,
        name: GITHUB_EVENTS.pullRequestChanged,
        data: { repository: changed.repository.full_name, event }
      }
    }
  }
}
