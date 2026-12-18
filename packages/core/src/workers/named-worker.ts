import type { LogLine } from '#/host/mcp-server-log.ts'

export type WorkerLog = { info: LogLine; warn: LogLine; error: LogLine }

export type WorkerLogger = {
  child: (bindings: Record<string, unknown>) => WorkerLog
}

export type NamedWorker = { threadId: string; name?: string }
