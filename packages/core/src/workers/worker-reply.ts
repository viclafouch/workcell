import type { ModelMessage } from '@tanstack/ai'
import { HOST_USER } from '#/host/access.ts'
import type { WorkerHost } from './interventions.ts'
import type { WorkerView } from './worker-view.ts'

function textOf({ content }: ModelMessage) {
  if (typeof content === 'string') {
    return content
  }

  return (content ?? [])
    .flatMap((part) => {
      return part.type === 'text' ? [part.content] : []
    })
    .join('')
}

export function sleepsOnAReply({
  phase,
  outcome,
  waits,
  pullRequest
}: Pick<WorkerView, 'phase' | 'outcome' | 'waits' | 'pullRequest'>) {
  return (
    phase === 'idle' &&
    outcome === undefined &&
    waits.length === 0 &&
    pullRequest === undefined
  )
}

export async function readLastReply(
  { host, harness }: WorkerHost,
  threadId: string
) {
  const view = await host.observe(harness, { user: HOST_USER, threadId })
  const messages = await view.transcript()
  const last = messages.findLast(({ role }) => {
    return role === 'assistant'
  })

  return last === undefined ? undefined : textOf(last) || undefined
}
