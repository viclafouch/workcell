import React from 'react'

const MOBILE_QUERY = '(width < 768px)'

const subscribe = (onChange: () => void) => {
  const mediaQuery = window.matchMedia(MOBILE_QUERY)
  mediaQuery.addEventListener('change', onChange)

  return () => {
    mediaQuery.removeEventListener('change', onChange)
  }
}

const readIsMobile = () => {
  return window.matchMedia(MOBILE_QUERY).matches
}

const readIsMobileOnServer = () => {
  return false
}

export const useIsMobile = () => {
  return React.useSyncExternalStore(
    subscribe,
    readIsMobile,
    readIsMobileOnServer
  )
}
