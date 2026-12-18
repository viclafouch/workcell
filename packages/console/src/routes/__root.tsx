import type React from 'react'
import monoFont from '@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2?url'
import bodyFont from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url'
import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  ScriptOnce,
  Scripts
} from '@tanstack/react-router'
import { FixtureDatasetToggle } from '#/components/dev/fixture-dataset-toggle.tsx'
import { DEFAULT_BRAND_NAME, pageTitleOf } from '#/constants/brand.ts'
import { COLOR_SCHEME_SCRIPT } from '#/lib/color-scheme.ts'
import type { HostConnectionAtom } from '#/lib/host-connection.ts'
import { SIDEBAR_WIDTH_SCRIPT } from '#/lib/sidebar-width.ts'
import appCss from '#/styles.css?url'

const FONT_PRELOADS = [bodyFont, monoFont].map((href) => {
  return {
    rel: 'preload',
    href,
    as: 'font',
    type: 'font/woff2',
    crossOrigin: 'anonymous' as const
  }
})

type RootDocumentProps = {
  children: React.ReactNode
}

const RootDocument = ({ children }: RootDocumentProps) => {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta
          name="color-scheme"
          content="light dark"
          suppressHydrationWarning
        />
        <HeadContent />
        <ScriptOnce>{COLOR_SCHEME_SCRIPT}</ScriptOnce>
        <ScriptOnce>{SIDEBAR_WIDTH_SCRIPT}</ScriptOnce>
      </head>
      <body>
        <a
          href="#main-content"
          className="sr-only rounded-md bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-overlay"
        >
          Skip to the content
        </a>
        {children}
        <FixtureDatasetToggle />
        <Scripts />
      </body>
    </html>
  )
}

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
  hostConnection: HostConnectionAtom
}>()({
  head: () => {
    return {
      meta: [
        { charSet: 'utf8' },
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, viewport-fit=cover'
        },
        { name: 'robots', content: 'noindex, nofollow' },
        {
          name: 'description',
          content:
            'What the workers and the orchestrator of this project do right now.'
        },
        { title: pageTitleOf(DEFAULT_BRAND_NAME) }
      ],
      links: [
        ...FONT_PRELOADS,
        { rel: 'stylesheet', href: appCss },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }
      ]
    }
  },
  shellComponent: RootDocument,
  component: Outlet
})
