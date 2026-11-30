import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createMigratedDatabase } from '#/testing/test-database.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  ASK_IF_THE_REVIEW_IS_ENOUGH,
  bash,
  finishTask,
  firstWaitId,
  REPOSITORY,
  SPENT_AFTER_ONE_CALL
} from './worker-fixtures.ts'
import {
  closeWorkerTestbed,
  openWorkers,
  openWorkerTestbed,
  runWorkerThenStop,
  tellToStop,
  waitForArchive,
  type OpenedWorkers
} from './worker-testbed.ts'

async function interventionsOf(agent: OpenedWorkers, threadId: string) {
  const views = await agent.viewWorkers()
  const view = views.find((candidate) => {
    return candidate.threadId === threadId
  })

  return view?.interventions.map(({ at, ...intervention }) => {
    return intervention
  })
}

async function whoAndWhatOf(agent: OpenedWorkers, threadId: string) {
  const interventions = (await interventionsOf(agent, threadId)) ?? []

  return interventions.map(({ id, kind, by }) => {
    return { id, kind, by }
  })
}

async function causeOf(agent: OpenedWorkers, threadId: string) {
  const [intervention] = (await interventionsOf(agent, threadId)) ?? []

  return intervention?.cause
}

async function recordingTimesOf(agent: OpenedWorkers, threadId: string) {
  const views = await agent.viewWorkers()

  return views
    .filter((view) => {
      return view.threadId === threadId
    })
    .flatMap(({ interventions }) => {
      return interventions.map(({ at }) => {
        return at
      })
    })
}

describe('the interventions of a person in a task', () => {
  beforeAll(async () => {
    await openWorkerTestbed()
  })

  afterAll(async () => {
    await closeWorkerTestbed()
  })

  it('shows zero for a task that needed nobody', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.'
    })
    await worker.firstTurn

    await expect(
      interventionsOf(agent, worker.threadId)
    ).resolves.toStrictEqual([])
  })

  it('records a message of a person once, when it arrives twice and after a host restart', async () => {
    const url = await createMigratedDatabase()
    const worker = await runWorkerThenStop(url, [{ text: 'On it.' }], {
      repository: REPOSITORY,
      task: 'Fix the login.'
    })
    const message = {
      threadId: worker.threadId,
      sender: TEST_STARTER,
      inputId: 'slack:steer',
      message: 'Use the dev branch.'
    }

    await using restarted = await openWorkers(url, [
      { text: 'On the dev branch.' },
      { text: 'Still on it.' }
    ])
    const before = Temporal.Now.instant().epochMilliseconds
    await restarted.workers.messageWorker(message)
    await restarted.workers.messageWorker(message)
    const [recordedAt = 0] = await recordingTimesOf(restarted, worker.threadId)

    expect(recordedAt).toBeGreaterThanOrEqual(before)

    await expect(
      interventionsOf(restarted, worker.threadId)
    ).resolves.toStrictEqual([
      {
        id: 'person:slack:steer',
        kind: 'message',
        by: TEST_STARTER.id,
        cause: 'Use the dev branch.'
      }
    ])
  })

  it('records the answer to a question of the worker, with the question as what led to it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [
      ASK_IF_THE_REVIEW_IS_ENOUGH,
      { text: 'Going on.' }
    ])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the login.'
    })
    await worker.firstTurn

    await agent.workers.messageWorker({
      threadId: worker.threadId,
      sender: TEST_STARTER,
      inputId: 'slack:answer',
      message: 'Go on.'
    })

    await expect(whoAndWhatOf(agent, worker.threadId)).resolves.toStrictEqual([
      {
        id: 'person:slack:answer',
        kind: 'answer',
        by: TEST_STARTER.id
      }
    ])
    await expect(causeOf(agent, worker.threadId)).resolves.toContain(
      'The review is posted: is it enough?'
    )
  })

  it('records the answer to a budget stop, with the stop as what led to it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [bash('git init --quiet'), { text: 'I stop here, as asked.' }],
      { limits: SPENT_AFTER_ONE_CALL }
    )
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Start a repository.'
    })
    await worker.firstTurn

    await agent.workers.messageWorker({
      threadId: worker.threadId,
      sender: TEST_STARTER,
      inputId: 'slack:budget',
      message: 'Stop there.'
    })

    await expect(whoAndWhatOf(agent, worker.threadId)).resolves.toStrictEqual([
      {
        id: 'person:slack:budget',
        kind: 'budget',
        by: TEST_STARTER.id
      }
    ])
    await expect(causeOf(agent, worker.threadId)).resolves.toContain(
      'Alpha used its budget'
    )
  })

  it('records an approval once, when the same click arrives after a host restart', async () => {
    const url = await createMigratedDatabase()
    const worker = await runWorkerThenStop(url, [bash('echo merged')], {
      repository: REPOSITORY,
      task: 'Merge it.'
    })
    await using restarted = await openWorkers(url, [{ text: 'Merged.' }])
    const view = await restarted.host.observe(restarted.harness, {
      threadId: worker.threadId
    })
    const { pendingWaits } = await view.snapshot()
    const approval = {
      threadId: worker.threadId,
      waitId: firstWaitId(pendingWaits),
      approver: TEST_STARTER,
      answer: 'once'
    } as const

    await restarted.workers.answerApproval(approval)
    await restarted.workers.answerApproval(approval)

    await expect(
      whoAndWhatOf(restarted, worker.threadId)
    ).resolves.toStrictEqual([
      {
        id: `approval:${approval.waitId}`,
        kind: 'approval',
        by: TEST_STARTER.id
      }
    ])
    await expect(causeOf(restarted, worker.threadId)).resolves.toContain(
      'echo merged'
    )
  })

  it('records a stop of a person, with what the worker waited for as what led to it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [ASK_IF_THE_REVIEW_IS_ENOUGH])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Review the login.'
    })
    await worker.firstTurn
    const view = await agent.host.observe(agent.harness, {
      threadId: worker.threadId
    })
    const { pendingWaits } = await view.snapshot()
    const [wait] = pendingWaits
    const stop = { threadId: worker.threadId, user: TEST_STARTER }

    await agent.workers.stopWorker(stop)
    await expect
      .poll(() => {
        return view.snapshot()
      })
      .toMatchObject({ status: 'idle', pendingWaits: [] })
    await agent.workers.stopWorker(stop)

    await expect(whoAndWhatOf(agent, worker.threadId)).resolves.toStrictEqual([
      {
        id: `stop:${wait?.waitId}`,
        kind: 'stop',
        by: TEST_STARTER.id
      }
    ])
    await expect(causeOf(agent, worker.threadId)).resolves.toContain(
      'The review is posted: is it enough?'
    )
  })
})

describe('the interventions that end a task', () => {
  beforeAll(async () => {
    await openWorkerTestbed()
  })

  afterAll(async () => {
    await closeWorkerTestbed()
  })

  it('records a task taken over by a person, beside the message that told the worker so', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [
      { text: 'On it.' },
      finishTask({
        report: undefined,
        outcome: 'manual',
        cause: 'A person finishes the change by hand.'
      })
    ])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.'
    })
    await worker.firstTurn

    await tellToStop(agent, worker.threadId)
    await waitForArchive(agent, worker.threadId)

    await expect(
      interventionsOf(agent, worker.threadId)
    ).resolves.toStrictEqual([
      {
        id: `person:slack:stop:${worker.threadId}`,
        kind: 'message',
        by: TEST_STARTER.id,
        cause: 'Close it.'
      },
      {
        id: 'takeover',
        kind: 'takeover',
        by: TEST_STARTER.id,
        cause: 'A person finishes the change by hand.'
      }
    ])
  })

  it('records the intervention that ends a task once, at the time it names, beside its outcome', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.'
    })
    await worker.firstTurn
    const mergedAt = 1_796_000_000_000
    const end = {
      threadId: worker.threadId,
      report: 'Merged.',
      outcome: { value: 'success' as const },
      intervention: {
        id: 'merge:merge-1',
        kind: 'merge' as const,
        by: 'octo-reviewer',
        at: mergedAt,
        cause: 'https://github.com/acme/app/pull/42'
      }
    }

    await agent.workers.finishWorker(end)
    await agent.workers.finishWorker(end)
    await waitForArchive(agent, worker.threadId)

    await expect(
      interventionsOf(agent, worker.threadId)
    ).resolves.toStrictEqual([
      {
        id: 'merge:merge-1',
        kind: 'merge',
        by: 'octo-reviewer',
        cause: 'https://github.com/acme/app/pull/42'
      }
    ])
    await expect(
      recordingTimesOf(agent, worker.threadId)
    ).resolves.toStrictEqual([mergedAt])
  })
})
