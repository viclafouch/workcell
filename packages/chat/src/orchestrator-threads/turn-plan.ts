import type { StreamChunk } from 'chat'
import { EventType, type StreamChunk as TurnEvent } from '@tanstack/ai'

const TITLE_MAX_LENGTH = 150

const STEP_DETAILS_MAX_LENGTH = 1000

const PLAN_DETAILS_MAX_LENGTH = 6000

const FIRST_SENTENCE = /^(?<sentence>.+?[.!?:])(?:\s|$)/su

type ChunkSink = { push: (chunk: StreamChunk) => void }

function clipped(text: string, length: number) {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text
}

export function thoughtStepOf(thought: string) {
  const text = thought.trim()
  const sentence =
    FIRST_SENTENCE.exec(text)?.groups?.sentence ?? text.split('\n')[0] ?? ''

  return {
    title: clipped(sentence, TITLE_MAX_LENGTH),
    details: text.slice(sentence.length).trim()
  }
}

export function createTurnPlan(reply: ChunkSink) {
  const thoughts = new Map<string, string>()
  let sentDetailsLength = 0

  const fittedDetails = (details: string) => {
    const room = Math.min(
      STEP_DETAILS_MAX_LENGTH,
      PLAN_DETAILS_MAX_LENGTH - sentDetailsLength
    )

    if (details === '' || room <= 0) {
      return {}
    }

    const fitted = clipped(details, room)
    sentDetailsLength += fitted.length

    return { details: fitted }
  }

  const showThought = (messageId: string) => {
    const { title, details } = thoughtStepOf(thoughts.get(messageId) ?? '')

    if (title === '') {
      return
    }

    reply.push({ type: 'plan_update', title })
    reply.push({
      type: 'task_update',
      id: `thought-${messageId}`,
      title,
      status: 'complete',
      ...fittedDetails(details)
    })
  }

  const onEvent = (event: TurnEvent) => {
    if (event.type === EventType.REASONING_MESSAGE_CONTENT) {
      const thought = thoughts.get(event.messageId) ?? ''
      thoughts.set(event.messageId, `${thought}${event.delta}`)
    }

    if (event.type === EventType.REASONING_MESSAGE_END) {
      showThought(event.messageId)
    }
  }

  return { onEvent }
}
