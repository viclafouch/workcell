import type { SessionIndexEntry } from '@tanstack/ai-persistence'
import { queryOptions } from '@tanstack/react-query'
import { createHostClient } from '#/lib/harness.ts'
import { getHasBot } from '#/server/bot-threads.functions.ts'

const BOT_THREADS_PAGE = 20

export const BOT_THREADS_QUERY_KEY = ['bot-threads'] as const

export const getHasBotQueryOpts = () => {
  return queryOptions({
    queryKey: ['has-bot'],
    queryFn: () => {
      return getHasBot()
    },
    staleTime: Infinity
  })
}

export const titleOfThread = ({ title }: Pick<SessionIndexEntry, 'title'>) => {
  return title ?? 'Untitled thread'
}

export const listBotThreadsQueryOpts = () => {
  return queryOptions({
    queryKey: BOT_THREADS_QUERY_KEY,
    queryFn: async ({ client }) => {
      if (!(await client.query(getHasBotQueryOpts()))) {
        return null
      }

      const page = await createHostClient('bot').sessions.list({
        limit: BOT_THREADS_PAGE
      })

      return page.entries
    }
  })
}
