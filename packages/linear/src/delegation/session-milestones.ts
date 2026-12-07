import { z } from 'zod'
import { LinearDocument } from '@linear/sdk'
import type {
  ListedWorker,
  LiveWorker,
  OnWorkerChange,
  UpdateWorkerParams,
  WorkerChange
} from '@workcell/core'
import {
  pullRequestOpenedLine,
  workerDoneLine,
  workerStartedLine,
  workerStoppedLine,
  workerWaitsLine
} from '#/prompts/linear.ts'
import type {
  LinearAppApi,
  SessionActivity,
  SessionUrl
} from './agent-session-api.ts'
import { sessionOfInput } from './session-input.ts'

const { AgentActivityType } = LinearDocument

const PULL_REQUEST_LABEL = 'Pull request'

const MERGED_OUTCOMES = new Set(['success', 'flawed'])

const STARTED = 'started'

const WAITING = 'waiting'

const FINISHED = 'finished'

const postsSchema = z.object({
  linearSessionPosts: z.array(z.string()).default([])
})

type Milestone = {
  key: string
  activity: SessionActivity
  url?: SessionUrl
}

type SessionMilestonesParams = {
  linear: Pick<LinearAppApi, 'postActivity' | 'addSessionUrl'>
  updateWorker: (update: UpdateWorkerParams) => Promise<void>
}

function finishOf({ name, report, outcome }: ListedWorker): Milestone {
  return {
    key: FINISHED,
    activity:
      outcome !== undefined && MERGED_OUTCOMES.has(outcome.value)
        ? {
            type: AgentActivityType.Response,
            body: report ?? workerDoneLine(name)
          }
        : {
            type: AgentActivityType.Error,
            body: workerStoppedLine(name, outcome?.cause)
          }
  }
}

function pullRequestMilestones(
  name: string,
  pullRequest: string | undefined
): Milestone[] {
  return pullRequest === undefined
    ? []
    : [
        {
          key: `pull-request:${pullRequest}`,
          activity: {
            type: AgentActivityType.Thought,
            body: pullRequestOpenedLine(name, pullRequest)
          },
          url: { label: PULL_REQUEST_LABEL, url: pullRequest }
        }
      ]
}

function waitMilestones(
  name: string,
  liveStatus: LiveWorker['liveStatus']
): Milestone[] {
  return liveStatus === 'waiting'
    ? [
        {
          key: WAITING,
          activity: {
            type: AgentActivityType.Elicitation,
            body: workerWaitsLine(name)
          }
        }
      ]
    : []
}

function liveMilestonesOf({
  name,
  subject,
  pullRequest,
  liveStatus
}: LiveWorker): Milestone[] {
  return [
    {
      key: STARTED,
      activity: {
        type: AgentActivityType.Thought,
        body: workerStartedLine(name, subject ?? name)
      }
    },
    ...pullRequestMilestones(name, pullRequest),
    ...waitMilestones(name, liveStatus)
  ]
}

function milestonesOf(change: WorkerChange) {
  return change.type === 'finished'
    ? [finishOf(change.worker)]
    : liveMilestonesOf(change.worker)
}

function keptPosts(change: WorkerChange, posts: readonly string[]) {
  return change.type === 'status' && change.worker.liveStatus === 'running'
    ? posts.filter((key) => {
        return key !== WAITING
      })
    : posts
}

export function linearSessionMilestones({
  linear,
  updateWorker
}: SessionMilestonesParams): OnWorkerChange {
  const postedOf = new Map<string, readonly string[]>()
  const turns = new Map<string, Promise<unknown>>()

  const post = async (change: WorkerChange, session: string) => {
    const { threadId } = change.worker
    const linearSessionPosts =
      postedOf.get(threadId) ??
      postsSchema.parse(change.worker).linearSessionPosts
    const posts = keptPosts(change, linearSessionPosts)
    const fresh = milestonesOf(change).filter(({ key }) => {
      return !posts.includes(key)
    })

    for (const { activity, url } of fresh) {
      // oxlint-disable-next-line no-await-in-loop -- the session shows the milestones in the order they happened
      await linear.postActivity(session, activity)

      if (url !== undefined) {
        // oxlint-disable-next-line no-await-in-loop -- the link follows its own milestone
        await linear.addSessionUrl(session, url)
      }
    }

    const next = [
      ...posts,
      ...fresh.map(({ key }) => {
        return key
      })
    ]

    postedOf.set(threadId, next)

    if (next.join('\n') !== linearSessionPosts.join('\n')) {
      await updateWorker({ threadId, metadata: { linearSessionPosts: next } })
    }
  }

  const postAfter = async (
    previous: Promise<unknown> | undefined,
    change: WorkerChange,
    session: string
  ) => {
    await Promise.allSettled([previous])
    await post(change, session)
  }

  return async (change) => {
    const { threadId, inputId } = change.worker
    const session = sessionOfInput(inputId)

    if (session === undefined) {
      return
    }

    const turn = postAfter(turns.get(threadId), change, session)
    turns.set(threadId, turn)

    try {
      await turn
    } finally {
      if (turns.get(threadId) === turn && change.type === 'finished') {
        turns.delete(threadId)
        postedOf.delete(threadId)
      }
    }
  }
}
