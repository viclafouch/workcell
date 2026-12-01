import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarnessHost } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { WorkerMetadata } from '@workcell/core'
import {
  createHostFreeSandbox,
  defineTestWorker,
  SILENT_HOST_LOGGER,
  TEST_STARTER
} from '@workcell/core/testing'
import { issueTaskFact } from '#/plugins/issue-fact.ts'

const WORKER_METADATA: WorkerMetadata = {
  name: 'Alpha',
  task: 'Take the GitHub issue acme/app#12 to a pull request on acme/app.',
  repository: 'acme/app',
  branch: 'issue-12-login'
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

async function systemPromptOf(metadata: WorkerMetadata) {
  const systemPrompts: string[] = []
  const model = fakeText()
  model.setResponses([
    (call) => {
      systemPrompts.push(JSON.stringify(call.request.systemPrompts))

      return { text: 'Waiting on review.' }
    }
  ])
  const host = createHarnessHost({
    persistence: memoryPersistence(),
    logger: SILENT_HOST_LOGGER
  })
  const worker = defineTestWorker({
    host,
    model,
    hostFree,
    plugins: [issueTaskFact]
  })
  const session = await host.open(worker, {
    threadId: 'worker-issue-fact',
    user: TEST_STARTER
  })

  await session.updateIndexEntry(() => {
    return { metadata }
  })

  await session.send('Go on.')
  await host.close()

  return systemPrompts.join('\n')
}

describe('the issue of a task', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()
  })

  afterAll(async () => {
    await hostFree.destroy()
  })

  it('names the issue of the task, and the line that closes it on merge', async () => {
    const systemPrompt = await systemPromptOf({
      ...WORKER_METADATA,
      subject: 'acme/app#12'
    })

    expect(systemPrompt).toContain(
      'The GitHub issue of this task: acme/app#12. The description of its pull request carries `Closes acme/app#12`, so the merge closes the issue.'
    )
  })

  it('names no issue for a subject that is no GitHub issue', async () => {
    const systemPrompt = await systemPromptOf({
      ...WORKER_METADATA,
      subject: 'TASK-7'
    })

    expect(systemPrompt).not.toContain('The GitHub issue of this task')
  })
})
