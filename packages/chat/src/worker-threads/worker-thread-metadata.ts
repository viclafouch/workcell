import { z } from 'zod'
import { workerMetadataSchema, type WorkerMetadata } from '@workcell/core'

const threadSchema = z.object({ chatThreadId: z.string() })

const openingSchema = z.object({ messageId: z.string(), links: z.string() })

export const postedLinesSchema = z.object({
  chatPostedLines: z.array(z.string()).default([])
})

export const threadMetadataSchema = workerMetadataSchema.extend({
  ...threadSchema.partial().shape,
  chatOpening: openingSchema.optional(),
  ...postedLinesSchema.partial().shape
})

export type ThreadMetadata = z.infer<typeof threadMetadataSchema>

export const openedThreadSchema = threadSchema.extend({
  chatOpening: openingSchema
})

export type OpenedThreadMetadata = z.infer<typeof openedThreadSchema>

export function threadOf(metadata: unknown): string | undefined {
  return threadSchema.safeParse(metadata).data?.chatThreadId
}

export function workerThreadOf(metadata: WorkerMetadata | undefined) {
  const threadId = threadOf(metadata)

  return metadata === undefined || threadId === undefined
    ? undefined
    : { threadId, worker: metadata.name }
}
