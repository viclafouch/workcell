import { z } from 'zod'

export class InfrastructureError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'InfrastructureError'
  }
}

const infrastructureErrorSchema = z.object({
  name: z.literal('InfrastructureError')
})

export function matchIsInfrastructureError(
  error: unknown
): error is InfrastructureError {
  return infrastructureErrorSchema.safeParse(error).success
}
