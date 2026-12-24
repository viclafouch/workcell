import { describe, expect, it } from 'vitest'
import { createMemoryState } from '@chat-adapter/state-memory'
import type {
  ReviewVerdict,
  TeamApproval,
  TeamPullRequest
} from '@workcell/core'
import {
  BOT_USER,
  openSlackChat,
  SILENT_CHAT_LOGGER,
  TEAM,
  useSlackApi
} from '#/__tests__/test-doubles.ts'
import { openChatConnection } from '#/connection/chat-connection.ts'
import { createChatSurface } from '#/connection/chat-surface.ts'
import { REVIEW_RELAY_LINES } from '#/prompts/review-relay.ts'
import { createReviewRelay } from '#/review-relay/review-relay.ts'

const ASK_CHANNEL = 'C_ASK'

const REVIEW_CHANNEL = 'C_REVIEW'

const OWNER = 'U_OWNER'

const REVIEWER = 'U_REVIEWER'

const COLLEAGUE = 'U_COLLEAGUE'

const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/7'

const REQUEST: TeamPullRequest = {
  key: '#7',
  title: 'Bump the SDK',
  url: PULL_REQUEST_URL,
  description: '',
  state: 'open',
  headCommit: 'a1b2c3',
  teamReview: 'awaited',
  author: 'octocat',
  files: []
}

const BLIND: ReviewVerdict = {
  isRequest: true,
  kind: 'blind',
  summary: 'It bumps @acme/sdk <!channel>.',
  focus: 'Only the version moves.',
  neverBlindPaths: []
}

const GITHUB_DOWN = new Error('GitHub is down')

function slackTime(ago: Temporal.DurationLike) {
  const { epochMilliseconds } = Temporal.Now.instant().subtract(ago)

  return `${epochMilliseconds}`.replace(/(?=\d{3}$)/u, '.')
}

const A_MINUTE_AGO = slackTime({ minutes: 1 })

const slackApi = useSlackApi()

type BedParams = {
  request?: Partial<TeamPullRequest>
  verdict?: Partial<ReviewVerdict>
  readErrors?: Error[]
  state?: ReturnType<typeof createMemoryState>
}

async function openBed({
  request,
  verdict,
  readErrors = [],
  state
}: BedParams = {}) {
  const slackChat = openSlackChat(state)
  const approvals: TeamApproval[] = []
  const asked: string[] = []
  const sorted: unknown[] = []
  const surface = createChatSurface({ chat: slackChat.chat })
  const relay = createReviewRelay({
    chat: slackChat.chat,
    surface,
    reviews: {
      urlsIn: (text) => {
        return text.includes(PULL_REQUEST_URL) ? [PULL_REQUEST_URL] : []
      },
      read: async () => {
        const error = readErrors.shift()

        if (error !== undefined) {
          throw error
        }

        return { ...REQUEST, ...request }
      },
      approvedLike: async () => {
        return []
      },
      approve: async (approval) => {
        approvals.push(approval)
      }
    },
    sort: async ({ message, threadOpening }) => {
      sorted.push({ message: message.text, opening: threadOpening?.text })

      return { ...BLIND, ...verdict }
    },
    watchedChannel: `slack:${ASK_CHANNEL}`,
    reviewChannel: `slack:${REVIEW_CHANNEL}`,
    reviewers: [OWNER, REVIEWER],
    approver: OWNER,
    logger: SILENT_CHAT_LOGGER
  })
  const orchestratorCall = async () => {
    asked.push('orchestrator')
  }
  const connection = await openChatConnection({
    chat: slackChat.chat,
    orchestrator: {
      ask: orchestratorCall,
      reply: orchestratorCall,
      stop: orchestratorCall
    },
    logger: SILENT_CHAT_LOGGER,
    reviewRelay: relay
  })

  return {
    ...slackChat,
    relay,
    approvals,
    asked,
    sorted,
    [Symbol.asyncDispose]: async () => {
      await connection[Symbol.asyncDispose]()
    }
  }
}

function posted(text: string, fields: Record<string, string> = {}) {
  return {
    type: 'message',
    user: COLLEAGUE,
    channel: ASK_CHANNEL,
    channel_type: 'channel',
    ts: '100.0001',
    text,
    ...fields
  }
}

function threadHolds(...messages: ReturnType<typeof posted>[]) {
  slackApi.answer('conversations.replies', { ok: true, messages })
}

function click(user: string, value: string) {
  return {
    type: 'block_actions',
    team: { id: TEAM },
    user: { id: user, username: user, name: user, team_id: TEAM },
    api_app_id: 'A_APP',
    token: 'verification-token',
    trigger_id: 'trigger-1',
    container: {
      type: 'message',
      message_ts: '900.0001',
      channel_id: REVIEW_CHANNEL,
      is_ephemeral: false
    },
    channel: { id: REVIEW_CHANNEL, name: 'reviews' },
    message: { type: 'message', ts: '900.0001', text: 'The brief' },
    actions: [
      {
        type: 'button',
        action_id: 'review_request_approve',
        block_id: 'actions',
        value,
        action_ts: '1793886000.000001'
      }
    ]
  }
}

const APPROVE_VALUE = JSON.stringify({
  url: PULL_REQUEST_URL,
  headCommit: REQUEST.headCommit
})

function posts() {
  return slackApi.writes('chat.postMessage').map(({ body }) => {
    return body
  })
}

function writtenChannels() {
  return new Set(
    slackApi.calls
      .filter(({ method }) => {
        return !method.startsWith('conversations.')
      })
      .map(({ body }) => {
        return body.channel
      })
  )
}

describe('the relay of the review requests', () => {
  it('posts a blind approval with its button in the channel of the reviewers, pings nobody, and writes nothing where it was asked', async () => {
    await using bed = await openBed()
    const ask = posted(`ba please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    await expect.poll(posts).toHaveLength(1)

    const [brief] = posts()

    expect(brief?.channel).toBe(REVIEW_CHANNEL)
    expect(brief?.blocks).toContain(PULL_REQUEST_URL)
    expect(brief?.blocks).toContain('review_request_approve')
    expect(brief?.blocks).not.toMatch(/<!|@/u)
    expect(writtenChannels()).toStrictEqual(new Set([REVIEW_CHANNEL]))
  })

  it('names the approved pull request that a request repeats, with its approver', async () => {
    await using bed = await openBed({
      verdict: {
        repeated: {
          key: '#3',
          url: 'https://github.com/acme/app/pull/3',
          files: [],
          approver: 'monalisa'
        }
      }
    })
    const ask = posted(`approve please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    expect(posts()[0]?.blocks).toContain(
      'Like https://github.com/acme/app/pull/3, approved by monalisa.'
    )
  })

  it('pings the reviewers on a review, with no approval button', async () => {
    await using bed = await openBed({ verdict: { kind: 'review' } })
    const ask = posted(`review please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    await expect.poll(posts).toHaveLength(1)

    const [brief] = posts()

    expect(brief?.blocks).toContain(`<@${OWNER}> <@${REVIEWER}>`)
    expect(brief?.blocks).not.toContain('review_request_approve')
  })

  it('gives no button and no ping when the pull request does not wait for the team', async () => {
    await using bed = await openBed({ request: { teamReview: 'not-needed' } })
    const ask = posted(`review please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    await expect.poll(posts).toHaveLength(1)

    const [brief] = posts()

    expect(brief?.blocks).toContain('waits for no approval')
    expect(brief?.blocks).not.toContain('review_request_approve')
    expect(brief?.blocks).not.toContain('<@')
  })

  it.each([
    ['asks for nothing', { verdict: { isRequest: false } }],
    ['links a merged pull request', { request: { state: 'merged' as const } }]
  ])('stays silent on a message that %s', async (_case, params) => {
    await using bed = await openBed(params)
    const ask = posted(`nice one ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    expect(posts()).toStrictEqual([])
  })

  it('reads the pull request of the thread when a reply asks again', async () => {
    await using bed = await openBed()
    const opening = posted(`approve please ${PULL_REQUEST_URL}`)
    const reply = posted('can you approve again?', {
      ts: '100.0002',
      thread_ts: '100.0001'
    })
    threadHolds(opening, reply)

    await bed.deliverEvent(reply)

    await expect.poll(posts).toHaveLength(1)

    expect(bed.sorted).toStrictEqual([
      {
        message: 'can you approve again?',
        opening: `approve please <${PULL_REQUEST_URL}>`
      }
    ])
  })

  it('never hands a mention in the watched channel to the orchestrator, and leaves a reviewer alone', async () => {
    await using bed = await openBed()
    const ask = posted(`<@${BOT_USER}> look at ${PULL_REQUEST_URL}`, {
      user: OWNER
    })
    threadHolds(ask)

    await bed.deliverEvent({ ...ask, type: 'app_mention' })

    expect(bed.asked).toStrictEqual([])
    expect(writtenChannels()).toStrictEqual(new Set())
  })

  it('stays silent on a pull request the team approved already', async () => {
    await using bed = await openBed({ request: { teamReview: 'given' } })
    const ask = posted(`approve please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    expect(bed.sorted).toStrictEqual([])
    expect(posts()).toStrictEqual([])
  })

  it('takes a request again after a failure, and posts one brief once it reads', async () => {
    await using bed = await openBed({ readErrors: [GITHUB_DOWN] })
    const ask = posted(`approve please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)

    expect(posts()).toStrictEqual([])

    await bed.relay.catchUp()
    await bed.relay.catchUp()

    expect(posts()).toHaveLength(1)
    expect(posts()[0]?.blocks).toContain('review_request_approve')
  })

  it('tells the reviewers once when a pull request stays out of reach', async () => {
    await using bed = await openBed({
      readErrors: [GITHUB_DOWN, GITHUB_DOWN, GITHUB_DOWN, GITHUB_DOWN]
    })
    const ask = posted(`approve please ${PULL_REQUEST_URL}`)
    threadHolds(ask)

    await bed.deliverEvent(ask)
    await bed.relay.catchUp()
    await bed.relay.catchUp()

    expect(posts()).toStrictEqual([])

    await bed.relay.catchUp()
    await bed.relay.catchUp()

    expect(posts()).toHaveLength(1)
    expect(posts()[0]?.blocks).toContain('I could not read')
  })

  it('leaves alone what was posted before it first watched the channel', async () => {
    const ask = posted(`approve please ${PULL_REQUEST_URL}`, {
      ts: A_MINUTE_AGO
    })
    threadHolds(ask)
    slackApi.answer('conversations.history', { ok: true, messages: [ask] })
    await using bed = await openBed()

    await bed.relay.catchUp()

    expect(bed.sorted).toStrictEqual([])
    expect(posts()).toStrictEqual([])
  })

  it('reads a request and a reply it missed at the next start, once across two starts', async () => {
    const state = createMemoryState()

    {
      await using bed = await openBed({ state })
      await bed.relay.catchUp()
    }

    const askedAt = slackTime({ seconds: -1 })
    const repliedAt = slackTime({ seconds: -2 })
    const ask = posted(`approve please ${PULL_REQUEST_URL}`, { ts: askedAt })
    const reply = posted('approve again please', {
      ts: repliedAt,
      thread_ts: askedAt
    })
    threadHolds(ask, reply)
    slackApi.answer('conversations.history', {
      ok: true,
      messages: [{ ...ask, reply_count: 1, latest_reply: repliedAt }]
    })

    {
      await using bed = await openBed({ state })
      await bed.relay.catchUp()

      expect(posts()).toHaveLength(2)
    }

    await using bed = await openBed({ state })
    await bed.relay.catchUp()

    expect(bed.sorted).toStrictEqual([])
    expect(posts()).toHaveLength(2)
  })
})

describe('the approval button of a brief', () => {
  it('approves the commit of the brief for the owner of the token, then says so in place of the button', async () => {
    await using bed = await openBed()

    await bed.deliverClick(click(OWNER, APPROVE_VALUE))

    expect(bed.approvals).toStrictEqual([
      { url: PULL_REQUEST_URL, headCommit: REQUEST.headCommit }
    ])

    const [edit] = slackApi.writes('chat.update')

    expect(edit?.body.blocks).toContain(`Approved by <@${OWNER}>`)
    expect(edit?.body.blocks).not.toContain('review_request_approve')
  })

  it('approves nothing on a click of someone else', async () => {
    await using bed = await openBed()

    await bed.deliverClick(click(REVIEWER, APPROVE_VALUE))

    expect(bed.approvals).toStrictEqual([])
    expect(slackApi.writes('chat.postEphemeral')[0]?.body.markdown_text).toBe(
      REVIEW_RELAY_LINES.notApprover
    )
  })

  it.each([
    [
      'moved since the brief',
      { headCommit: 'd4e5f6' },
      REVIEW_RELAY_LINES.moved
    ],
    [
      'is approved already',
      { teamReview: 'given' as const },
      REVIEW_RELAY_LINES.settled
    ]
  ])(
    'approves nothing when the pull request %s',
    async (_case, request, line) => {
      await using bed = await openBed({ request })

      await bed.deliverClick(click(OWNER, APPROVE_VALUE))

      expect(bed.approvals).toStrictEqual([])
      expect(slackApi.writes('chat.update')[0]?.body.blocks).toContain(line)
    }
  )

  it('tells the owner it approved when the chat refuses the edit', async () => {
    slackApi.answer('chat.update', { ok: false, error: 'internal_error' })
    await using bed = await openBed()

    await bed.deliverClick(click(OWNER, APPROVE_VALUE))

    expect(bed.approvals).toHaveLength(1)
    expect(
      slackApi.writes('chat.postEphemeral')[0]?.body.markdown_text
    ).toContain('Approved by')
  })
})
