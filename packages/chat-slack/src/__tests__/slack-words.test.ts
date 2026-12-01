import { ConsoleLogger, stringifyMarkdown } from 'chat'
import { describe, expect, it } from 'vitest'
import { createSlackAdapter } from '@chat-adapter/slack'
import { slackWords } from '#/slack-words.ts'

const slack = createSlackAdapter({
  botToken: 'xoxb-test-bot-token',
  signingSecret: 'test-signing-secret',
  logger: new ConsoleLogger('silent')
})

const WORDS = 'keep the tone of the other pages, short sentences'

const FOOTER = '*Sent using* <@U0APPUSER>'

const FOOTER_BLOCKS = [
  {
    type: 'rich_text',
    block_id: 'words',
    elements: [
      {
        type: 'rich_text_section',
        elements: [{ type: 'text', text: WORDS }]
      }
    ]
  },
  {
    type: 'context',
    block_id: 'mcp_attribution_footer',
    elements: [{ type: 'mrkdwn', text: FOOTER, verbatim: false }]
  }
]

function eventOf(fields: Record<string, unknown>) {
  return {
    type: 'message',
    user: 'U0PERSON',
    channel: 'C0CHANNEL',
    ts: '1796048695.100409',
    thread_ts: '1796048663.591029',
    ...fields
  }
}

function wordsAsRead(
  raw: Record<string, unknown>,
  resolvedText = String(raw.text)
) {
  const message = slack.parseMessage(eventOf({ ...raw, text: resolvedText }))

  return stringifyMarkdown(
    slackWords(Object.assign(message, { raw: eventOf(raw) }))
  ).trimEnd()
}

describe('the words of a person on Slack', () => {
  it('leaves out the footer that Slack adds to a message an app sends for a person', () => {
    expect(
      wordsAsRead({
        app_id: 'A0APP',
        text: `${WORDS} ${FOOTER}`,
        blocks: FOOTER_BLOCKS
      })
    ).toBe(WORDS)
  })

  it('keeps the names that the chat resolved in the words before the footer', () => {
    expect(
      wordsAsRead(
        {
          app_id: 'A0APP',
          text: `<@U0BOT> ${WORDS} ${FOOTER}`,
          blocks: FOOTER_BLOCKS
        },
        `<@U0BOT|helper-bot> ${WORDS} ${FOOTER}`
      )
    ).toBe(`@helper-bot ${WORDS}`)
  })

  it('keeps every word of a message a person typed', () => {
    expect(wordsAsRead({ text: `${WORDS} *really*` })).toBe(
      `${WORDS} **really**`
    )
  })
})
