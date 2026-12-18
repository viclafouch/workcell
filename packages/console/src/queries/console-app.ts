import type { App } from '@modelcontextprotocol/ext-apps/react'
import { queryOptions } from '@tanstack/react-query'
import { CONSOLE_TOOL_NAMES } from '@workcell/core/client'
import { boardOf, panelOf } from '#/lib/console-app-results.ts'

const LIVE_REFRESH_MS = 10_000

export const getBoardQueryOpts = (app: App) => {
  return queryOptions({
    queryKey: [CONSOLE_TOOL_NAMES.board],
    queryFn: async () => {
      const result = await app.callServerTool({
        name: CONSOLE_TOOL_NAMES.board,
        arguments: {}
      })

      return boardOf(result)
    },
    staleTime: LIVE_REFRESH_MS,
    refetchInterval: LIVE_REFRESH_MS
  })
}

export const getWorkerQueryOpts = (app: App, threadId: string) => {
  return queryOptions({
    queryKey: [CONSOLE_TOOL_NAMES.worker, threadId],
    queryFn: async () => {
      const result = await app.callServerTool({
        name: CONSOLE_TOOL_NAMES.worker,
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
