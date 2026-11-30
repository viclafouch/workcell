import type { Message } from 'chat'
import { z } from 'zod'
import type { SlackAdapter } from '@chat-adapter/slack'

const APP_ATTRIBUTION_FOOTER = 'mcp_attribution_footer'

const attributedEventSchema = z.looseObject({
  type: z.string(),
  text: z.string(),
  blocks: z.array(
    z.looseObject({
      type: z.string(),
      block_id: z.string().optional(),
      elements: z
        .array(z.looseObject({ type: z.string(), text: z.string().optional() }))
        .optional()
    })
  )
})

type AttributedEvent = z.infer<typeof attributedEventSchema>

function isFooter({ block_id: blockId }: AttributedEvent['blocks'][number]) {
  return blockId === APP_ATTRIBUTION_FOOTER
}

function footerTextOf(event: AttributedEvent) {
  return event.blocks
    .find(isFooter)
    ?.elements?.map(({ text }) => {
      return text ?? ''
    })
    .join(' ')
}

export function slackWords(slack: Pick<SlackAdapter, 'parseMessage'>) {
  return (message: Message) => {
    const event = attributedEventSchema.safeParse(message.raw).data
    const footerText = event === undefined ? undefined : footerTextOf(event)

    if (
      event === undefined ||
      footerText === undefined ||
      !event.text.endsWith(footerText)
    ) {
      return message.formatted
    }

    return slack.parseMessage({
      ...event,
      text: event.text.slice(0, -footerText.length).trimEnd(),
      blocks: event.blocks.filter((block) => {
        return !isFooter(block)
      })
    }).formatted
  }
}
