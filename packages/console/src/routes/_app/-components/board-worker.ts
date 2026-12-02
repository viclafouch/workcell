import type { listWorkers } from '#/server/workers.functions.ts'

export type BoardWorker = Awaited<ReturnType<typeof listWorkers>>[number]
