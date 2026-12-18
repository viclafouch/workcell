import type { LogLine } from '#/connection.ts'

type RecordedLine = {
  level: 'warn' | 'error'
  details: Record<string, unknown>
  message: string
}

export function recordLogs() {
  const lines: RecordedLine[] = []
  const recordAt = (level: RecordedLine['level']): LogLine => {
    return (details, message) => {
      lines.push({ level, details, message })
    }
  }

  return { lines, logger: { warn: recordAt('warn'), error: recordAt('error') } }
}
