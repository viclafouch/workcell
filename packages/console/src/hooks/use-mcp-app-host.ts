import React from 'react'
import type {
  App,
  McpUiHostContext
} from '@modelcontextprotocol/ext-apps/react'

const showColorScheme = (context: McpUiHostContext | undefined) => {
  if (context?.theme !== undefined) {
    document.documentElement.dataset.colorScheme = context.theme
  }
}

export const useHostColorScheme = (app: App | null) => {
  React.useEffect(() => {
    if (app === null) {
      return
    }

    showColorScheme(app.getHostContext())
    app.addEventListener('hostcontextchanged', showColorScheme)

    return () => {
      app.removeEventListener('hostcontextchanged', showColorScheme)
    }
  }, [app])
}

export const useLinksThroughTheHost = (app: App | null) => {
  React.useEffect(() => {
    if (app === null) {
      return
    }

    const controller = new AbortController()
    document.addEventListener(
      'click',
      (event) => {
        const link =
          event.target instanceof Element
            ? event.target.closest<HTMLAnchorElement>('a[href]')
            : null

        if (link === null || !/^https?:/u.test(link.href)) {
          return
        }

        event.preventDefault()
        void app.openLink({ url: link.href })
      },
      { signal: controller.signal }
    )

    return () => {
      controller.abort()
    }
  }, [app])
}
