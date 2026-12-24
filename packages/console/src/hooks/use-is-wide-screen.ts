import React from 'react'
import { createMediaQuery } from '#/lib/media-query.ts'

const WIDE_SCREEN = createMediaQuery('(width >= 64rem)')

const readIsWideOnServer = () => {
  return true
}

export const useIsWideScreen = () => {
  return React.useSyncExternalStore(
    WIDE_SCREEN.subscribe,
    WIDE_SCREEN.matches,
    readIsWideOnServer
  )
}
