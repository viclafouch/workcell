import { vi } from 'vitest'
import { openWorkers } from './worker-testbed.ts'

export function mergedFinish(threadId: string) {
  return {
    threadId,
    report: 'Merged.',
    outcome: { value: 'success' as const }
  }
}

type OpenWorkersParams = { url: string; originUrl: string }

export async function openWorkersThatStopAt(
  write: 'archive' | 'update',
  { url, originUrl }: OpenWorkersParams
) {
  const agent = await openWorkers(url, [], { originUrl })
  vi.spyOn(agent.host.sessions, write).mockRejectedValueOnce(
    new Error('The host stopped.')
  )

  return agent
}
