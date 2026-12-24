import { beforeAll, describe, expect, it } from 'vitest'
import type { WorkerMetadata } from '@workcell/core'
import { createHostFreeSandbox } from '@workcell/core/testing'
import { taskPullRequest } from '#/plugins/task-pull-request.ts'
import { workerSystemPromptOf } from './worker-system-prompt.ts'

const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/42'

const PULL_REQUEST_FACT = `The pull request of this task: ${PULL_REQUEST_URL}.`

const WORKER_METADATA: WorkerMetadata = {
  name: 'Alpha',
  task: 'Take TASK-7 to a pull request.',
  repository: 'acme/app',
  branch: 'task-7-login'
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

async function systemPromptOf(metadata: WorkerMetadata) {
  return workerSystemPromptOf({
    hostFree,
    metadata,
    plugin: taskPullRequest,
    threadId: 'worker-task-pull-request'
  })
}

describe('the pull request of a task', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()

    return async () => {
      await hostFree.destroy()
    }
  })

  it('shows the worker the pull request that the watcher recorded', async () => {
    const systemPrompt = await systemPromptOf({
      ...WORKER_METADATA,
      pullRequest: PULL_REQUEST_URL
    })

    expect(systemPrompt).toContain(PULL_REQUEST_FACT)
  })

  it('shows no pull request before the watcher records one', async () => {
    const systemPrompt = await systemPromptOf(WORKER_METADATA)

    expect(systemPrompt).not.toContain('The pull request of this task')
  })
})
