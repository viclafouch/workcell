import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import { definePlugin, PermissionRules } from '@tanstack/ai-harness'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  ENTRY_SKILL,
  REPOSITORY,
  toolResults
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'
import { PullRequestOpeners } from '#/workers/rules/required-review.ts'

const OPEN_PULL_REQUEST = 'open_pull_request'

const OPENED = 'The pull request is open.'

const OPEN_THE_PULL_REQUEST = {
  toolCalls: [{ name: OPEN_PULL_REQUEST, input: {} }]
}

const LOAD_THE_REVIEW = {
  toolCalls: [{ name: 'load_skill', input: { name: ENTRY_SKILL } }]
}

function loadThenSubagent(input: Record<string, unknown>) {
  return [
    LOAD_THE_REVIEW,
    { toolCalls: [{ name: 'subagent', input }] },
    { text: 'No finding.' }
  ]
}

const REVIEW_IN_A_SUBAGENT = loadThenSubagent({
  task: 'Review the diff.',
  skill: ENTRY_SKILL
})

function pullRequestTool(opened: string[]) {
  return definePlugin({
    name: 'test/pull-request',
    setup: () => {
      return {
        tools: [
          toolDefinition({
            name: OPEN_PULL_REQUEST,
            description: 'Open the pull request of the task.',
            inputSchema: z.object({})
          }).server(() => {
            opened.push(OPEN_PULL_REQUEST)

            return OPENED
          })
        ],
        contribute: [
          PullRequestOpeners.item(OPEN_PULL_REQUEST),
          PermissionRules.item({
            tool: OPEN_PULL_REQUEST,
            decision: 'allow',
            kind: 'execute'
          })
        ]
      }
    }
  })
}

const TASK = { repository: REPOSITORY, task: 'Ship the change.' }

describe('a worker whose project requires its review', () => {
  beforeAll(() => {
    return openWorkerTestbed({ hasEntrySkill: true })
  })

  it('opens no pull request before its review, and learns why', async () => {
    const opened: string[] = []
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [OPEN_THE_PULL_REQUEST, { text: 'Blocked.' }],
      { review: ENTRY_SKILL, plugins: [pullRequestTool(opened)] }
    )
    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await worker.firstTurn
    await using session = await agent.host.open(agent.harness, {
      user: TEST_STARTER,
      threadId: worker.threadId
    })

    expect(opened).toStrictEqual([])
    expect(toolResults(await session.transcript())).toContain(
      `load the skill ${ENTRY_SKILL}`
    )
  })

  it('opens its pull request once it ran its review, also after a host restart', async () => {
    const opened: string[] = []
    const url = await createMigratedDatabase()
    const first = await openWorkers(
      url,
      [...REVIEW_IN_A_SUBAGENT, { text: 'Reviewed.' }],
      { review: ENTRY_SKILL }
    )
    const { threadId, firstTurn } = await first.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await firstTurn
    await first.crash()

    await using restarted = await openWorkers(
      url,
      [OPEN_THE_PULL_REQUEST, { text: 'Opened.' }],
      { review: ENTRY_SKILL, plugins: [pullRequestTool(opened)] }
    )
    await using session = await restarted.host.open(restarted.harness, {
      user: TEST_STARTER,
      threadId
    })
    await session.send('Open the pull request.')

    expect(opened).toStrictEqual([OPEN_PULL_REQUEST])
  })

  it('opens no pull request when it loads its review and reviews alone, with no subagent', async () => {
    const opened: string[] = []
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [LOAD_THE_REVIEW, OPEN_THE_PULL_REQUEST, { text: 'Blocked.' }],
      { review: ENTRY_SKILL, plugins: [pullRequestTool(opened)] }
    )
    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await worker.firstTurn

    expect(opened).toStrictEqual([])
  })

  it('opens no pull request after a subagent that ran for no review', async () => {
    const opened: string[] = []
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [
        ...loadThenSubagent({ task: 'List the files of the repository.' }),
        OPEN_THE_PULL_REQUEST,
        { text: 'Blocked.' }
      ],
      { review: ENTRY_SKILL, plugins: [pullRequestTool(opened)] }
    )
    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await worker.firstTurn

    expect(opened).toStrictEqual([])
  })

  it('opens its pull request with no review when the project names none', async () => {
    const opened: string[] = []
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [OPEN_THE_PULL_REQUEST, { text: 'Opened.' }],
      { plugins: [pullRequestTool(opened)] }
    )
    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await worker.firstTurn

    expect(opened).toStrictEqual([OPEN_PULL_REQUEST])
  })
})
