import { z } from 'zod'

const NOT_FOUND_STATUS = 404

const statusSchema = z.object({ statusCode: z.number() })

export function hasStatus(error: unknown, status: number) {
  return statusSchema.safeParse(error).data?.statusCode === status
}

export function isNotFound(error: unknown) {
  return hasStatus(error, NOT_FOUND_STATUS)
}
