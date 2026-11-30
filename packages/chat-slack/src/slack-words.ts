import type { Message, Nodes, Paragraph, Root } from 'chat'
import { z } from 'zod'

const APP_ATTRIBUTION_FOOTER = 'mcp_attribution_footer'

const FOOTER_LABEL = /^\*(?<label>[^*]+)\*/u

const attributedEventSchema = z.looseObject({
  blocks: z.array(
    z.looseObject({
      block_id: z.string().optional(),
      elements: z
        .array(z.looseObject({ text: z.string().optional() }))
        .optional()
    })
  )
})

type FooterLabelParams = z.infer<typeof attributedEventSchema>

type Inline = Paragraph['children'][number]

function footerLabelOf({ blocks }: FooterLabelParams) {
  const footer = blocks.find(({ block_id: blockId }) => {
    return blockId === APP_ATTRIBUTION_FOOTER
  })
  const [first] = footer?.elements ?? []

  return FOOTER_LABEL.exec(first?.text ?? '')?.groups?.label
}

function textOf(node: Nodes): string {
  if ('value' in node) {
    return node.value
  }

  return 'children' in node ? node.children.map(textOf).join('') : ''
}

function withoutTrailingSpace(inlines: readonly Inline[]): Inline[] {
  const last = inlines.at(-1)

  if (last?.type !== 'text') {
    return [...inlines]
  }

  const value = last.value.trimEnd()

  return value === ''
    ? inlines.slice(0, -1)
    : [...inlines.slice(0, -1), { ...last, value }]
}

function withoutFooter(root: Root, label: string) {
  const last = root.children.at(-1)

  if (last?.type !== 'paragraph') {
    return root
  }

  const footerAt = last.children.findLastIndex((inline) => {
    return inline.type === 'strong' && textOf(inline) === label
  })

  if (footerAt === -1) {
    return root
  }

  const words = withoutTrailingSpace(last.children.slice(0, footerAt))

  return {
    ...root,
    children: [
      ...root.children.slice(0, -1),
      ...(words.length === 0 ? [] : [{ ...last, children: words }])
    ]
  }
}

export function slackWords(message: Message): Root {
  const event = attributedEventSchema.safeParse(message.raw).data
  const label = event === undefined ? undefined : footerLabelOf(event)

  return label === undefined
    ? message.formatted
    : withoutFooter(message.formatted, label)
}
