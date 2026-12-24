export const createMediaQuery = (query: string) => {
  return {
    subscribe: (onChange: () => void) => {
      const mediaQuery = window.matchMedia(query)
      mediaQuery.addEventListener('change', onChange)

      return () => {
        mediaQuery.removeEventListener('change', onChange)
      }
    },
    matches: () => {
      return window.matchMedia(query).matches
    }
  }
}
