import type { App } from '@modelcontextprotocol/ext-apps/react'
import { queryOptions } from '@tanstack/react-query'
import { SHOW_BOARD_TOOL, SHOW_WORKER_TOOL } from '#/constants/console-app.ts'
import { boardOf, panelOf } from '#/lib/console-app-results.ts'

const LIVE_REFRESH_MS = 10_000

export const showBoardQueryOpts = (app: App) => {
  return queryOptions({
    queryKey: [SHOW_BOARD_TOOL],
    queryFn: async () => {
      const result = await app.callServerTool({
        name: SHOW_BOARD_TOOL,
        arguments: {}
      })

      return boardOf(result)
    },
    staleTime: LIVE_REFRESH_MS,
    refetchInterval: LIVE_REFRESH_MS
  })
}

export const showWorkerQueryOpts = (app: App, threadId: string) => {
  return queryOptions({
    queryKey: [SHOW_WORKER_TOOL, threadId],
    queryFn: async () => {
      const result = await app.callServerTool({
        name: SHOW_WORKER_TOOL,
        arguments: { worker: threadId }
      })

      return panelOf(result)
    },
    staleTime: LIVE_REFRESH_MS,
    refetchInterval: ({ state }) => {
      return state.data?.worker.outcome === undefined ? LIVE_REFRESH_MS : false
    }
  })
}
