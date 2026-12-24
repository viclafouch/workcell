import { z } from 'zod'

type ToolResultTextParams = { content: unknown }

export function toolResultText({ content }: ToolResultTextParams) {
  return z
    .array(z.object({ text: z.string() }).partial())
    .parse(content)
    .map(({ text }) => {
      return text ?? ''
    })
    .join('\n')
}
