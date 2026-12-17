import { z } from 'zod'
import type { App } from '@modelcontextprotocol/ext-apps/react'
import type { Board } from '#/server/board-read.ts'
import type { WorkerPanel } from '#/server/worker-panel.ts'

type ToolResult = Awaited<ReturnType<App['callServerTool']>>

export type Shown =
  | { view: 'board'; board: Board | null }
  | { view: 'worker'; threadId: string; panel: WorkerPanel | null }

const boardShapeSchema = z.object({
  capacity: z.number(),
  inProgress: z.array(z.object({})),
  done: z.array(z.object({}))
})

const panelShapeSchema = z.object({
  worker: z.object({ threadId: z.string(), name: z.string() }),
  marks: z.object({})
})

const matchIsBoard = (value: unknown): value is Board => {
  return boardShapeSchema.safeParse(value).success
}

const matchIsWorkerPanel = (value: unknown): value is WorkerPanel => {
  return panelShapeSchema.safeParse(value).success
}

export const boardOf = ({ isError, structuredContent }: ToolResult) => {
  return isError !== true && matchIsBoard(structuredContent)
    ? structuredContent
    : null
}

export const panelOf = ({ isError, structuredContent }: ToolResult) => {
  return isError !== true && matchIsWorkerPanel(structuredContent)
    ? structuredContent
    : null
}

export const shownOf = (result: ToolResult): Shown | null => {
  const board = boardOf(result)

  if (board !== null) {
    return { view: 'board', board }
  }

  const panel = panelOf(result)

  return panel === null
    ? null
    : { view: 'worker', threadId: panel.worker.threadId, panel }
}

export const failureOf = ({ content }: ToolResult) => {
  const text = content.find((block) => {
    return block.type === 'text'
  })

  return text?.type === 'text' ? text.text : 'The host gave nothing to show.'
}
