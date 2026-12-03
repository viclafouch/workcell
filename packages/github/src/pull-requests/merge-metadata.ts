import { z } from 'zod'

export const mergeMetadataSchema = z.object({
  hostMerge: z
    .object({ head: z.string(), uuid: z.string().optional() })
    .optional(),
  mergeRefusal: z.string().optional()
})

export type HostMerge = z.infer<typeof mergeMetadataSchema>['hostMerge']
