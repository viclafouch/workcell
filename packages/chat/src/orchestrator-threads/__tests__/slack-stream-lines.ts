import { z } from 'zod'
import type { SlackCall } from '#/__tests__/test-doubles.ts'

const streamChunksSchema = z.array(
  z.looseObject({
    type: z.string(),
    text: z.string().optional(),
    id: z.string().optional(),
    title: z.string().optional(),
    status: z.string().optional(),
    details: z.string().optional()
  })
)

function chunkLines(body: Record<string, string>) {
  const chunks = streamChunksSchema.parse(JSON.parse(body.chunks ?? '[]'))

  return chunks.map(({ type, text, id, title, status, details }) => {
    return type === 'markdown_text'
      ? `text ${text}`
      : [type === 'task_update' ? 'task' : type, id, title, status, details]
          .filter(Boolean)
          .join(' ')
  })
}

function callLines({ method, body }: SlackCall) {
  if (method === 'agents.sessions.setStatus') {
    return [`status ${body.thread_ts} ${body.status}`]
  }

  if (method === 'chat.startStream') {
    return [
      `stream ${body.thread_ts} to ${body.recipient_user_id} of ${body.recipient_team_id}`,
      ...chunkLines(body)
    ]
  }

  if (method === 'chat.appendStream') {
    return chunkLines(body)
  }

  if (method === 'chat.stopStream') {
    return [...chunkLines(body), `stop ${body.session_status}`]
  }

  if (method === 'chat.postMessage') {
    return [`post ${body.thread_ts}: ${body.markdown_text ?? body.text}`]
  }

  return [`${method} ${body.thread_ts}`]
}

const TEXT_LINE = 'text '

export function streamLinesOf(calls: readonly SlackCall[]) {
  const lines: string[] = []

  for (const line of calls.flatMap(callLines)) {
    const last = lines.at(-1)

    if (line.startsWith(TEXT_LINE) && last?.startsWith(TEXT_LINE)) {
      lines.splice(-1, 1, `${last}${line.slice(TEXT_LINE.length)}`)
    } else {
      lines.push(line)
    }
  }

  return lines
}

export function streamTextOf(calls: readonly SlackCall[]) {
  return streamLinesOf(calls)
    .filter((line) => {
      return line.startsWith(TEXT_LINE)
    })
    .map((line) => {
      return line.slice(TEXT_LINE.length)
    })
    .join('')
}
