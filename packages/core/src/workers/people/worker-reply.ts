import type { ModelMessage } from '@tanstack/ai'
import type { HarnessUser } from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import type { WorkerView } from '#/workers/view/worker-view.ts'
import type { Workers } from '#/workers/workers.ts'
import type { WorkerHost } from './interventions.ts'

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

function sleepsOnAReply({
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

const REPLY_WAIT_PREFIX = 'reply-'

const REPLY_MESSAGE_MAX = 1000

type ReplyWaitView = Pick<
  WorkerView,
  | 'threadId'
  | 'name'
  | 'phase'
  | 'outcome'
  | 'waits'
  | 'pullRequest'
  | 'startedAt'
  | 'lastActiveAt'
>

type ReplyReader = (threadId: string) => Promise<string | undefined>

type AnswerReplyOrWaitParams = {
  workers: Pick<Workers, 'answerWait' | 'messageWorker'>
  threadId: string
  waitId: string
  person: HarnessUser
  answer: string
  inputId: string
}

export function clippedText(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export async function openWaitsOf(view: ReplyWaitView, lastReply: ReplyReader) {
  if (!sleepsOnAReply(view)) {
    return view.waits
  }

  const reply = await lastReply(view.threadId)

  return [
    {
      waitId: `${REPLY_WAIT_PREFIX}${view.lastActiveAt ?? view.startedAt}`,
      kind: 'question' as const,
      message: clippedText(
        reply ?? `${view.name} waits for your reply.`,
        REPLY_MESSAGE_MAX
      )
    }
  ]
}

export async function answerReplyOrWait({
  workers,
  threadId,
  waitId,
  person,
  answer,
  inputId
}: AnswerReplyOrWaitParams) {
  if (!waitId.startsWith(REPLY_WAIT_PREFIX)) {
    return workers.answerWait({ threadId, waitId, person, answer })
  }

  await workers.messageWorker({
    threadId,
    sender: person,
    inputId,
    message: answer
  })

  return true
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
