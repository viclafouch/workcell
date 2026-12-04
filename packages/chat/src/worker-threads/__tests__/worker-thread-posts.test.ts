import type { CardElement } from 'chat'
import { describe, expect, it } from 'vitest'
import { EventType, type StreamChunk } from '@tanstack/ai'
import { sentFileActivity } from '@workcell/core'
import { cardActivity } from '#/cards/card-activity.ts'
import { messageOfChunk } from '#/worker-threads/worker-thread-posts.ts'

const CARD: CardElement = {
  type: 'card',
  title: 'Checks',
  children: [{ type: 'text', content: 'All green' }]
}

const SENT_NOTES = { key: 'sent-files/worker-1/notes', name: 'notes.md' }

const SENT_FILES = {
  take: async (key: string) => {
    return key === SENT_NOTES.key ? new TextEncoder().encode('# Notes') : null
  }
}

function rawActivity(activityType: string, content: object): StreamChunk {
  return {
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: 'row-1',
    activityType,
    content,
    replace: true
  }
}

describe('messageOfChunk', () => {
  it('turns a card row into a card, and a sent-file row into its file', async () => {
    const cardPost = await messageOfChunk(
      cardActivity.snapshot('card-1', { card: CARD }),
      SENT_FILES
    )
    const filePost = await messageOfChunk(
      sentFileActivity.snapshot('sent-file-1', SENT_NOTES),
      SENT_FILES
    )

    expect(cardPost).toStrictEqual({ card: CARD })
    expect(filePost).toMatchObject({
      markdown: '',
      files: [{ filename: 'notes.md' }]
    })
  })

  it('posts nothing for another row or a bad value', async () => {
    expect(
      await Promise.all([
        messageOfChunk(rawActivity('workcell.other', {}), SENT_FILES),
        messageOfChunk(
          rawActivity(sentFileActivity.activityType, { name: 'notes.md' }),
          SENT_FILES
        ),
        messageOfChunk(
          rawActivity(cardActivity.activityType, { card: 'none' }),
          SENT_FILES
        )
      ])
    ).toStrictEqual([undefined, undefined, undefined])
  })
})
