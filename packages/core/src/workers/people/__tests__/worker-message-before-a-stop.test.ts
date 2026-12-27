import { beforeAll, describe, expect, it } from 'vitest'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import { bash, REPOSITORY } from '#/workers/__tests__/worker-fixtures.ts'
import {
  observeWorker,
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers
} from '#/workers/__tests__/worker-testbed.ts'

const LAST_MINUTE_MESSAGE = 'Keep the old button.'

const CALLS_WITH_THE_CRASHED_TURN_RUN_AGAIN = 3

async function waitForAnApprovalAheadOfAMessage(url: string) {
  const callStarts = Promise.withResolvers<null>()
  const messageIsSent = Promise.withResolvers<null>()
  const agent = await openWorkers(url, [
    async () => {
      callStarts.resolve(null)
      await messageIsSent.promise

      return bash('echo merged')
    }
  ])
  const worker = await agent.workers.startWorker({
    repository: REPOSITORY,
    starter: TEST_STARTER,
    task: 'Restyle the login.'
  })
  await callStarts.promise
  await agent.workers.messageWorker({
    threadId: worker.threadId,
    sender: TEST_STARTER,
    inputId: 'slack:last-minute',
    message: LAST_MINUTE_MESSAGE
  })
  messageIsSent.resolve(null)
  const view = await observeWorker(agent, worker.threadId)

  await expect
    .poll(() => {
      return view.snapshot()
    })
    .toMatchObject({ pendingWaits: [{ kind: 'approval', turn: true }] })

  return { agent, threadId: worker.threadId }
}

function recordRequests() {
  const requests: string[] = []
  const answer: FakeResponseStep = ({ request }) => {
    requests.push(JSON.stringify(request.messages))

    return { text: 'Done.' }
  }

  return {
    requests,
    responses: Array.from(
      { length: CALLS_WITH_THE_CRASHED_TURN_RUN_AGAIN },
      () => {
        return answer
      }
    )
  }
}

async function answerTheApproval(agent: OpenedWorkers, threadId: string) {
  await agent.workers.messageWorker({
    threadId,
    sender: TEST_STARTER,
    inputId: 'slack:answer',
    message: 'Merge it later.'
  })
}

describe('a message during the last model call before an approval', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('reaches the worker once a person answers the approval', async () => {
    const url = await createMigratedDatabase()
    const { agent, threadId } = await waitForAnApprovalAheadOfAMessage(url)
    await using _agent = agent
    const { requests, responses } = recordRequests()
    agent.model.setResponses(responses)

    await answerTheApproval(agent, threadId)

    await expect
      .poll(() => {
        return requests.join('\n')
      })
      .toContain(LAST_MINUTE_MESSAGE)
  })

  it('reaches the worker once a person answers the approval after a host restart', async () => {
    const url = await createMigratedDatabase()
    const { agent, threadId } = await waitForAnApprovalAheadOfAMessage(url)
    await agent.crash()
    const { requests, responses } = recordRequests()
    await using restarted = await openWorkers(url, responses)

    await answerTheApproval(restarted, threadId)

    await expect
      .poll(() => {
        return requests.join('\n')
      })
      .toContain(LAST_MINUTE_MESSAGE)
  })
})
