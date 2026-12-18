import { createServerFn } from '@tanstack/react-start'

export const getHasOrchestrator = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return context.harness.orchestrator !== undefined
  }
)
