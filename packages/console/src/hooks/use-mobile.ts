import React from 'react'
import { createMediaQuery } from '#/lib/media-query.ts'

const MOBILE = createMediaQuery('(width < 768px)')

const readIsMobileOnServer = () => {
  return false
}

export const useIsMobile = () => {
  return React.useSyncExternalStore(
    MOBILE.subscribe,
    MOBILE.matches,
    readIsMobileOnServer
  )
}
