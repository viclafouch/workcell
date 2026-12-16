import { beforeAll, describe, expect, it } from 'vitest'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { createLiveRows } from '#/live/live-rows.ts'
import { createMigratedDatabase } from '#/testing/test-database.ts'
import type { QueueRow } from '#/tracker/ticket.ts'
import {
  callTool,
  REPOSITORY,
  routedResponses,
  systemPromptTexts,
  toolResultsOf
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  askOrchestrator,
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'

const TRACKER_QUEUE = createLiveRows<QueueRow>({
  id: 'test/queue',
  getKey: ({ key }) => {
    return key
  }
})

const SHOWN_QUEUE: QueueRow[] = [
  {
    key: 'acme/app#12',
    title: 'Fix the login',
    url: 'https://github.com/acme/app/issues/12',
    state: { name: 'Open', category: 'open' },
    labels: [],
    assignees: [],
    place: 0
  }
]

const TRACKER_WAY_IN = {
  fact: 'A ticket that a starter labels agent-ready joins the queue, and a worker takes it as soon as the label lands and a place is free.',
  tracker: { name: 'Tracker', queue: TRACKER_QUEUE.live }
}

function recordSystemPromptsThen(
  systemPrompts: string[],
  next: ReturnType<typeof callTool>
): FakeResponseStep {
  return ({ request }) => {
    systemPrompts.push(...systemPromptTexts(request.systemPrompts))

    return next
  }
}

describe('the ways in of the orchestrator', () => {
  beforeAll(() => {
    TRACKER_QUEUE.replace(SHOWN_QUEUE)

    return openWorkerTestbed()
  })

  it('tells the model each way in that starts a worker, and names the tickets of the queue with the free places when asked what comes next', async () => {
    const systemPrompts: string[] = []
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      routedResponses([
        recordSystemPromptsThen(systemPrompts, callTool('list_workers', {})),
        { text: 'acme/app#12 comes next.' }
      ])
    )
    using _wayIn = agent.waysIn.add(TRACKER_WAY_IN)

    const answer = await askOrchestrator(agent, {
      message: 'What comes next?'
    })

    expect(systemPrompts.join('\n')).toContain(TRACKER_WAY_IN.fact)
    expect(toolResultsOf(answer.events).join('\n')).toContain(
      '"queue":[{"tracker":"Tracker","key":"acme/app#12","title":"Fix the login"'
    )
  })

  it('refuses a second worker on a ticket that a way in already holds in its queue, and names the next step', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      routedResponses([
        callTool('start_worker', {
          repository: REPOSITORY,
          task: 'Do the issue acme/app#12.',
          subject: 'acme/app#12'
        }),
        { text: 'It is next in line.' }
      ])
    )
    using _wayIn = agent.waysIn.add(TRACKER_WAY_IN)

    const answer = await askOrchestrator(agent, {
      message: 'Take acme/app#12.'
    })

    expect(toolResultsOf(answer.events).join('\n')).toContain(
      'acme/app#12 waits in the queue of Tracker, and its worker starts on its own as soon as a place frees. Start no worker for it: tell the user it is in line.'
    )
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
  })
})
