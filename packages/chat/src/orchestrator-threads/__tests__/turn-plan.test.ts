import type { StreamChunk } from 'chat'
import { describe, expect, it } from 'vitest'
import { EventType } from '@tanstack/ai'
import { createTurnPlan } from '#/orchestrator-threads/turn-plan.ts'

const LONG_THOUGHTS = 8

const LONG_THOUGHT_LENGTH = 2000

const PLAN_DETAILS_MAX_LENGTH = 6000

function detailsLengthOf(chunks: readonly StreamChunk[]) {
  return chunks.reduce((total, chunk) => {
    return chunk.type === 'task_update'
      ? total + (chunk.details?.length ?? 0)
      : total
  }, 0)
}

function openPlan() {
  const chunks: StreamChunk[] = []
  const plan = createTurnPlan({
    push: (chunk) => {
      chunks.push(chunk)
    }
  })

  const think = (messageId: string, thought: string) => {
    plan.onEvent({
      type: EventType.REASONING_MESSAGE_START,
      messageId,
      role: 'reasoning'
    })
    plan.onEvent({
      type: EventType.REASONING_MESSAGE_CONTENT,
      messageId,
      delta: thought
    })
    plan.onEvent({ type: EventType.REASONING_MESSAGE_END, messageId })
  }

  return { plan, chunks, think }
}

describe('the plan of a turn', () => {
  it('titles a thought with its first sentence, and keeps the rest as its details', () => {
    const { chunks, think } = openPlan()

    think('thought-1', ' I need the package list. Then I read each manifest. ')
    think('thought-2', 'Checking the changelog')

    expect(chunks).toMatchObject([
      { type: 'plan_update', title: 'I need the package list.' },
      {
        type: 'task_update',
        title: 'I need the package list.',
        details: 'Then I read each manifest.'
      },
      { type: 'plan_update', title: 'Checking the changelog' },
      { type: 'task_update', title: 'Checking the changelog' }
    ])
    expect(chunks[3]).not.toHaveProperty('details')
  })

  it('shows each thought of the model as a step once it ends, and titles the plan with it', () => {
    const { chunks, think } = openPlan()

    think('thought-1', 'Count the versions. Each package has a changelog.')

    expect(chunks).toStrictEqual([
      { type: 'plan_update', title: 'Count the versions.' },
      {
        type: 'task_update',
        id: 'thought-thought-1',
        title: 'Count the versions.',
        status: 'complete',
        details: 'Each package has a changelog.'
      }
    ])
  })

  it('shows nothing for a tool call or an empty thought', () => {
    const { plan, chunks, think } = openPlan()

    plan.onEvent({
      type: EventType.TOOL_CALL_START,
      toolCallId: 'call-1',
      toolCallName: 'read_file'
    })
    think('thought-1', '   ')

    expect(chunks).toStrictEqual([])
  })

  it('keeps the details of the whole plan under the size Slack accepts', () => {
    const { chunks, think } = openPlan()

    for (const index of Array.from({ length: LONG_THOUGHTS }).keys()) {
      think(
        `thought-${index}`,
        `Step ${index}. ${'x'.repeat(LONG_THOUGHT_LENGTH)}`
      )
    }

    expect(detailsLengthOf(chunks)).toBeLessThanOrEqual(PLAN_DETAILS_MAX_LENGTH)
  })
})
