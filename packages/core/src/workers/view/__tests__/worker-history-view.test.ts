import { beforeAll, describe, expect, it } from 'vitest'
import { fakeText } from '@tanstack/ai/testing'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { ROOMY_LIMITS } from '#/testing/test-doubles.ts'
import { TICKET_START } from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers
} from '#/workers/__tests__/worker-testbed.ts'

const DAYS_PAST_THE_RECENT_WINDOW = 8

async function finishAWeekAgo(agent: OpenedWorkers) {
  const started = await agent.workers.startWorker(TICKET_START)
  await started.firstTurn
  await agent.workers.finishWorker({
    threadId: started.threadId,
    report: 'Stopped.',
    outcome: { value: 'blocked', cause: 'It used its budget.' }
  })
  const changedAt = Temporal.Now.zonedDateTimeISO('UTC').subtract({
    days: DAYS_PAST_THE_RECENT_WINDOW
  }).epochMilliseconds
  await agent.workers.updateWorker({
    threadId: started.threadId,
    metadata: { outcome: { value: 'blocked', costUsd: 0, changedAt } }
  })

  return { threadId: started.threadId, changedAt }
}

function weeksAgo(weeks: number) {
  return Temporal.Now.zonedDateTimeISO('UTC').subtract({ weeks }).toInstant()
}

describe('the history of the finished tasks', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('reads the tasks that finished since an instant, each with its start and the model that ran it', async () => {
    const url = await createMigratedDatabase()
    const model = fakeText()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      model
    })
    const opened = Temporal.Now.instant()
    const { threadId, changedAt } = await finishAWeekAgo(agent)

    const [finished] = await agent.viewFinishedWorkers(weeksAgo(2))

    expect(finished).toMatchObject({
      threadId,
      phase: 'finished',
      model: model.model,
      outcome: { value: 'blocked', changedAt }
    })
    expect(finished?.startedAt).toBeGreaterThanOrEqual(opened.epochMilliseconds)
  })

  it('leaves out the tasks that finished before the instant, and the recent view keeps only its own window', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    await finishAWeekAgo(agent)

    const sinceYesterday = await agent.viewFinishedWorkers(
      Temporal.Now.zonedDateTimeISO('UTC').subtract({ days: 1 }).toInstant()
    )

    expect(sinceYesterday).toStrictEqual([])
    await expect.poll(agent.viewWorkers).toStrictEqual([])
  })

  it('reads one finished task by its thread however old it is, and nothing for a thread it does not know', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const { threadId } = await finishAWeekAgo(agent)

    const [finished] = await agent.viewFinishedWorkers(weeksAgo(2))

    expect(await agent.viewWorker(threadId)).toStrictEqual(finished)
    expect(await agent.viewWorker('no-such-thread')).toBeNull()
  })

  it('keeps the budget a task ran under once it finishes', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const started = await agent.workers.startWorker(TICKET_START)
    await started.firstTurn
    const [live] = await agent.viewWorkers()
    await agent.workers.finishWorker({
      threadId: started.threadId,
      report: 'Done.',
      outcome: { value: 'success' }
    })

    expect(await agent.viewWorker(started.threadId)).toMatchObject({
      phase: 'finished',
      budgetUsd: live?.budgetUsd
    })
    expect(live?.budgetUsd).toBe(ROOMY_LIMITS.maxCostUsd)
  })

  it('reads one live worker by its thread, as the view of every worker shows it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const started = await agent.workers.startWorker(TICKET_START)
    await started.firstTurn

    await expect
      .poll(async () => {
        const [shown] = await agent.viewWorkers()

        return shown?.phase
      })
      .toBe('idle')

    const [live] = await agent.viewWorkers()

    expect(await agent.viewWorker(started.threadId)).toStrictEqual(live)
  })
})
