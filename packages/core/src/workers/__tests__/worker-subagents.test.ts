import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { ReadableSpan } from '@opentelemetry/sdk-trace'
import type { ModelMessage, TextOptions } from '@tanstack/ai'
import { fakeText, type FakeResponseStep } from '@tanstack/ai/testing'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { createModelPricing } from '#/budget/pricing.ts'
import { HOST_USER } from '#/host/access.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import { subagentRunsOf } from '#/workers/subagent.ts'
import type { WorkerView } from '#/workers/view/worker-view.ts'
import {
  bash,
  callTool,
  firstWaitId,
  loggedLines,
  PROVIDER_COST_USD,
  ProviderCostFake,
  recordSpans,
  REPOSITORY
} from './worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers
} from './worker-testbed.ts'

const STANDARDS_TASK = 'Review the diff against the coding standards.'

const SPEC_TASK = 'Review the diff against the issue.'

const MERGE_TASK = 'Merge the reviewed change.'

const WORKER_CALL_AND_TWO_SUBAGENT_CALLS = 3

const SUBAGENT_MODEL = 'fake-subagent-model'

function isWorkerCall(request: TextOptions) {
  return JSON.stringify(request.systemPrompts).includes('AGENTS.md')
}

function hasToolResults(request: TextOptions) {
  return request.messages.some(({ role }) => {
    return role === 'tool'
  })
}

function byText(first: string, second: string) {
  return first.localeCompare(second)
}

function toolCallIdsOf(transcript: ModelMessage[]) {
  return transcript.flatMap((message) => {
    return message.role === 'tool' && message.toolCallId !== undefined
      ? [message.toolCallId]
      : []
  })
}

function tracedSubagentRunIds(spans: ReadableSpan[]) {
  const runIds = spans.flatMap(({ attributes }) => {
    const runId = attributes['workcell.subagent.run_id']

    return typeof runId === 'string' ? [runId] : []
  })

  return [...new Set(runIds)].toSorted(byText)
}

const budgetTurnLineSchema = z.tuple([
  z.object({ threadId: z.string().optional(), turnUsd: z.number().optional() }),
  z.string()
])

function budgetTurnUsdOf(lines: readonly string[], threadId: string) {
  return lines.flatMap((line) => {
    const [details, message] = budgetTurnLineSchema.parse(JSON.parse(line))

    return message.endsWith('worker turn usage') &&
      details.threadId === threadId
      ? [details.turnUsd]
      : []
  })[0]
}

async function subagentLedgerOf(agent: OpenedWorkers, threadId: string) {
  const view = await agent.host.observe(agent.harness, {
    user: HOST_USER,
    threadId
  })

  const { plugins } = await view.snapshot()

  return subagentRunsOf(plugins)
}

function seeTheView(
  seen: PromiseWithResolvers<WorkerView | null>,
  viewWorker: (threadId: string) => Promise<WorkerView | null>
): FakeResponseStep {
  return async ({ request }) => {
    seen.resolve(await viewWorker(request.threadId ?? ''))

    return { text: 'Reviewed.' }
  }
}

function reviewInTwoSubagents(
  childCalls: ModelMessage[][],
  childTools: string[][] = []
): FakeResponseStep {
  return ({ request }) => {
    if (!isWorkerCall(request)) {
      childCalls.push(request.messages)
      childTools.push(
        (request.tools ?? []).map(({ name }) => {
          return String(name)
        })
      )

      return { text: 'No finding.' }
    }

    return hasToolResults(request)
      ? { text: 'Reviewed.' }
      : {
          toolCalls: [
            ...callTool('subagent', { task: STANDARDS_TASK }).toolCalls,
            ...callTool('subagent', { task: SPEC_TASK }).toolCalls
          ]
        }
  }
}

describe('the subagents of a worker', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('gives each subagent its task only, none of the session of the worker', async () => {
    const childCalls: ModelMessage[][] = []
    const childTools: string[][] = []
    const respond = reviewInTwoSubagents(childCalls, childTools)
    await using agent = await openWorkers(await createMigratedDatabase(), [
      respond,
      respond,
      respond,
      respond
    ])

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the change before the pull request.'
    })
    await worker.firstTurn

    expect(
      childCalls
        .map((messages) => {
          return JSON.stringify(
            messages.map(({ role, content }) => {
              return { role, content }
            })
          )
        })
        .toSorted()
    ).toStrictEqual([
      JSON.stringify([{ role: 'user', content: STANDARDS_TASK }]),
      JSON.stringify([{ role: 'user', content: SPEC_TASK }])
    ])
    expect(
      childTools.map((names) => {
        return ['bash', 'finish_task', 'question'].map((name) => {
          return names.includes(name)
        })
      })
    ).toStrictEqual([
      [true, false, false],
      [true, false, false]
    ])
  })

  it('counts the spend of its subagents in the budget of the turn', async () => {
    const respond = reviewInTwoSubagents([])
    await using agent = await openWorkers(
      await createMigratedDatabase(),
      [respond, respond, respond, respond],
      {
        model: new ProviderCostFake('fake-model', {}),
        limits: { maxCostUsd: PROVIDER_COST_USD * 2 }
      }
    )

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the change before the pull request.'
    })
    await worker.firstTurn
    const view = await agent.host.observe(agent.harness, {
      user: HOST_USER,
      threadId: worker.threadId
    })

    expect(agent.model.state.callCount).toBe(WORKER_CALL_AND_TWO_SUBAGENT_CALLS)
    await expect(view.snapshot()).resolves.toMatchObject({
      pendingWaits: [{ kind: 'human', turn: true }]
    })
  })

  it('runs each subagent on the subagent model, and keeps its tool call, task, model, model calls, tokens, cost and outcome', async () => {
    const subagentModel = new ProviderCostFake(SUBAGENT_MODEL, {})
    subagentModel.setResponses([
      { text: 'No finding.' },
      { text: 'No finding.' }
    ])
    const respond = reviewInTwoSubagents([])
    const { observability, finishedSpans } = recordSpans()
    await using agent = await openWorkers(
      await createMigratedDatabase(),
      [respond, respond],
      {
        observability,
        subagentModel,
        pricing: createModelPricing({
          'fake-model': { input: 1, output: 1 },
          [SUBAGENT_MODEL]: { input: 1, output: 1 }
        })
      }
    )

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the change before the pull request.'
    })
    await worker.firstTurn
    const session = await agent.host.open(agent.harness, {
      user: TEST_STARTER,
      threadId: worker.threadId
    })
    const transcript = await session.transcript()
    const ledger = subagentRunsOf(session.snapshot().plugins)
    const runs = Object.values(ledger).toSorted((first, second) => {
      return byText(first.task, second.task)
    })

    expect(subagentModel.state.callCount).toBe(2)
    expect(tracedSubagentRunIds(finishedSpans())).toStrictEqual(
      Object.keys(ledger).toSorted(byText)
    )
    expect(
      runs
        .map(({ toolCallId = '' }) => {
          return toolCallId
        })
        .toSorted(byText)
    ).toStrictEqual(toolCallIdsOf(transcript).toSorted(byText))
    expect(
      runs.map(({ totalTokens }) => {
        return totalTokens > 0
      })
    ).toStrictEqual([true, true])
    expect(runs).toMatchObject([
      {
        task: STANDARDS_TASK,
        model: SUBAGENT_MODEL,
        outcome: 'finished',
        modelCalls: 1,
        costUsd: PROVIDER_COST_USD
      },
      {
        task: SPEC_TASK,
        model: SUBAGENT_MODEL,
        outcome: 'finished',
        modelCalls: 1,
        costUsd: PROVIDER_COST_USD
      }
    ])
  })

  it('shows the spend of the turn and of its subagents while the turn runs, the same as its budget counts', async () => {
    const subagentModel = new ProviderCostFake(SUBAGENT_MODEL, {})
    subagentModel.setResponses([
      { text: 'No finding.' },
      { text: 'No finding.' }
    ])
    const viewBeforeTheLastCall = Promise.withResolvers<WorkerView | null>()
    const respond = reviewInTwoSubagents([])
    const linesBefore = loggedLines.length
    await using agent = await openWorkers(
      await createMigratedDatabase(),
      [
        respond,
        seeTheView(viewBeforeTheLastCall, (threadId) => {
          return agent.viewWorker(threadId)
        })
      ],
      {
        model: new ProviderCostFake('fake-model', {}),
        subagentModel,
        pricing: createModelPricing({
          'fake-model': { input: 1, output: 1 },
          [SUBAGENT_MODEL]: { input: 1, output: 1 }
        })
      }
    )

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the change before the pull request.'
    })
    await worker.firstTurn

    await expect(viewBeforeTheLastCall.promise).resolves.toMatchObject({
      turnUsd: PROVIDER_COST_USD * WORKER_CALL_AND_TWO_SUBAGENT_CALLS
    })
    expect(
      budgetTurnUsdOf(loggedLines.slice(linesBefore), worker.threadId)
    ).toBe(PROVIDER_COST_USD * (WORKER_CALL_AND_TWO_SUBAGENT_CALLS + 1))
  })

  it('keeps a subagent that waits on an approval as waiting, and goes on in the same entry with its task after a host restart', async () => {
    const url = await createMigratedDatabase()
    const waitingSubagent = fakeText()
    waitingSubagent.setResponses([bash('echo merged')])
    const first = await openWorkers(
      url,
      [callTool('subagent', { task: MERGE_TASK })],
      { subagentModel: waitingSubagent }
    )
    const worker = await first.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Merge the change.'
    })
    await worker.firstTurn
    const waiting = await subagentLedgerOf(first, worker.threadId)
    await first.crash()
    const resumedSubagent = fakeText()
    resumedSubagent.setResponses([{ text: 'Merged.' }])
    await using restarted = await openWorkers(url, [{ text: 'Done.' }], {
      subagentModel: resumedSubagent
    })
    const view = await restarted.host.observe(restarted.harness, {
      user: HOST_USER,
      threadId: worker.threadId
    })
    const { pendingWaits } = await view.snapshot()

    await restarted.workers.answerApproval({
      threadId: worker.threadId,
      waitId: firstWaitId(pendingWaits),
      approver: TEST_STARTER,
      answer: 'once'
    })

    await expect
      .poll(() => {
        return resumedSubagent.state.callCount
      })
      .toBe(1)
    await expect
      .poll(() => {
        return view.snapshot()
      })
      .toMatchObject({ status: 'idle' })

    const resumed = await subagentLedgerOf(restarted, worker.threadId)

    expect(Object.values(waiting)).toMatchObject([
      { task: MERGE_TASK, outcome: 'waiting', modelCalls: 1 }
    ])
    expect(Object.keys(resumed)).toStrictEqual(Object.keys(waiting))
    expect(Object.values(resumed)).toMatchObject([
      { task: MERGE_TASK, outcome: 'finished', modelCalls: 2 }
    ])
  })
})
