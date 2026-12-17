import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConsoleApp } from '#/components/console-app/console-app.tsx'
import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import './console-app.css'

const TOOLTIP_DELAY_MS = 400

const queryClient = new QueryClient()

const root = document.querySelector('#root')

if (root !== null) {
  createRoot(root).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delay={TOOLTIP_DELAY_MS}>
          <ConsoleApp />
        </TooltipProvider>
      </QueryClientProvider>
    </React.StrictMode>
  )
}
