import { createHarnessHost, type HarnessPlugin } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { WorkerMetadata } from '@workcell/core'
import {
  defineTestWorker,
  SILENT_HOST_LOGGER,
  TEST_STARTER,
  type createHostFreeSandbox
} from '@workcell/core/testing'

type WorkerSystemPromptParams = {
  hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>
  metadata: WorkerMetadata
  plugin: HarnessPlugin
  threadId: string
}

export async function workerSystemPromptOf({
  hostFree,
  metadata,
  plugin,
  threadId
}: WorkerSystemPromptParams) {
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
    plugins: [plugin]
  })
  const session = await host.open(worker, { threadId, user: TEST_STARTER })

  await session.updateIndexEntry(() => {
    return { metadata }
  })

  await session.send('Go on.')
  await host.close()

  return systemPrompts.join('\n')
}
