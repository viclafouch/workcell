import { z } from 'zod'
import { SECRET_STORE_KINDS } from './secrets/secret-store.ts'

const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent'
] as const

const hostEnvShape = {
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  LOG_FILE: z.string().optional(),
  PATH: z.string(),
  SECRET_STORE: z.enum(SECRET_STORE_KINDS).default('keychain')
}

export function parseHostEnv<Shape extends z.ZodRawShape>(
  source: NodeJS.ProcessEnv,
  shape: Shape
) {
  const present = Object.fromEntries(
    Object.entries(source).filter(([, value]) => {
      return value !== ''
    })
  )

  return z.object({ ...hostEnvShape, ...shape }).parse(present)
}
