import { beforeAll, describe, expect, it } from 'vitest'
import type { WorkerMetadata } from '@workcell/core'
import { createHostFreeSandbox } from '@workcell/core/testing'
import { issueTaskFact } from '#/plugins/issue-fact.ts'
import { workerSystemPromptOf } from './worker-system-prompt.ts'

const WORKER_METADATA: WorkerMetadata = {
  name: 'Alpha',
  task: 'Take the GitHub issue acme/app#12 to a pull request on acme/app.',
  repository: 'acme/app',
  branch: 'issue-12-login'
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

async function systemPromptOf(metadata: WorkerMetadata) {
  return workerSystemPromptOf({
    hostFree,
    metadata,
    plugin: issueTaskFact,
    threadId: 'worker-issue-fact'
  })
}

describe('the issue of a task', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()

    return async () => {
      await hostFree.destroy()
    }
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
