export const TOOL_ERROR_CODES = [
  'not_allowed',
  'unknown_worker',
  'unknown_wait',
  'unknown_repository',
  'in_queue',
  'worker_busy',
  'no_free_place',
  'invalid_answer'
] as const

export const DENIED_BY_RULE = 'denied_by_rule'

const UNCODED = 'uncoded'

const FAILURE_CODES: ReadonlySet<string> = new Set([
  ...TOOL_ERROR_CODES,
  DENIED_BY_RULE
])

export function failureCodeOf(error: string) {
  const [opening = ''] = error.split(':', 1)

  return FAILURE_CODES.has(opening) ? opening : UNCODED
}
