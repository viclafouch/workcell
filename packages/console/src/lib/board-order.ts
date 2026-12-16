const SEPARATOR = ' '

export const threadIdsOf = (workers: readonly { threadId: string }[]) => {
  return workers
    .map(({ threadId }) => {
      return threadId
    })
    .join(SEPARATOR)
}

export const threadIdsIn = (shownThreadIds: string) => {
  return shownThreadIds === '' ? [] : shownThreadIds.split(SEPARATOR)
}
