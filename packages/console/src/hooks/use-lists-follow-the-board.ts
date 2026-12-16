import React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FEEDBACK_QUERY_KEY } from '#/queries/feedback.ts'
import { FINISHED_TASKS_QUERY_KEY } from '#/queries/numbers.ts'
import { workersCollection } from '#/stores/board.ts'

const FOLLOWED_LISTS = [FINISHED_TASKS_QUERY_KEY, FEEDBACK_QUERY_KEY]

export const useListsFollowTheBoard = () => {
  const queryClient = useQueryClient()

  React.useEffect(() => {
    const subscription = workersCollection.subscribeChanges((changes) => {
      const hasMoved = changes.some(({ type, value, previousValue }) => {
        return type !== 'update' || previousValue?.phase !== value.phase
      })

      if (hasMoved) {
        for (const queryKey of FOLLOWED_LISTS) {
          void queryClient.invalidateQueries(
            { queryKey },
            { cancelRefetch: false }
          )
        }
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [queryClient])
}
