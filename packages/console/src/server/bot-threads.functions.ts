import { createServerFn } from '@tanstack/react-start'

export const getHasBot = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return context.harness.bot !== undefined
  }
)
