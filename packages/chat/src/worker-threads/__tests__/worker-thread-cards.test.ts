import { describe, expect, it } from 'vitest'
import { openSlackChat, useSlackApi } from '#/__tests__/test-doubles.ts'
import { CHAT_LINES } from '#/prompts/chat.ts'
import {
  approvalCard,
  workerOpening
} from '#/worker-threads/worker-thread-cards.ts'
import { TASK_7_METADATA, WORKER_THREAD } from './worker-thread-fixtures.ts'

const MORE_STARTERS_THAN_A_BUTTON_NAMES = 11

const STARTERS = Array.from(
  { length: MORE_STARTERS_THAN_A_BUTTON_NAMES },
  (_starter, index) => {
    return `U_STARTER_${index}`
  }
)

const slackApi = useSlackApi()

describe('the cards of a worker thread, for a large team', () => {
  it('post with their buttons when Slack cannot name every allowed starter on them', async () => {
    await using slackChat = openSlackChat()
    const thread = slackChat.chat.thread(WORKER_THREAD)
    const opening = workerOpening({
      metadata: TASK_7_METADATA,
      title: 'Alpha',
      links: [],
      approvers: STARTERS,
      lines: CHAT_LINES,
      isOpen: true
    })

    await thread.post(opening.message)
    await thread.post(
      approvalCard({
        approvals: [{ waitId: 'wait-1', text: 'deploy' }],
        approvers: STARTERS,
        lines: CHAT_LINES
      })
    )

    const [openingBlocks = '', approvalBlocks = ''] = slackApi
      .writes('chat.postMessage')
      .map(({ body }) => {
        return body.blocks
      })

    expect(openingBlocks).toContain(CHAT_LINES.stop)
    expect(approvalBlocks).toContain(CHAT_LINES.approve)
    expect(approvalBlocks).not.toContain(STARTERS[0])
  })
})
