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

function wordsOf(event: Record<string, unknown>) {
  const message = slack.parseMessage({
    type: 'message',
    user: 'U0PERSON',
    channel: 'C0CHANNEL',
    ts: '1796048695.100409',
    thread_ts: '1796048663.591029',
    ...event
  })

  return stringifyMarkdown(slackWords(slack)(message)).trimEnd()
}

describe('the words of a person on Slack', () => {
  it('leaves out the footer that Slack adds to a message an app sends for a person', () => {
    expect(
      wordsOf({
        app_id: 'A0APP',
        text: `${WORDS} ${FOOTER}`,
        blocks: [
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
      })
    ).toBe(WORDS)
  })

  it('keeps every word of a message a person typed', () => {
    expect(wordsOf({ text: `${WORDS} *really*` })).toBe(`${WORDS} **really**`)
  })
})
