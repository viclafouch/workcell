import { InvalidAnswerError } from '#/workers/person-inputs.ts'
import {
  NoFreePlaceError,
  UnknownRepositoryError,
  WorkerBusyError
} from '#/workers/workers.ts'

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

type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number]

export function toolError(code: ToolErrorCode, message: string) {
  return new Error(`${code}: ${message}`)
}

function codeOf(error: unknown): ToolErrorCode | undefined {
  if (error instanceof NoFreePlaceError) {
    return 'no_free_place'
  }

  if (error instanceof WorkerBusyError) {
    return 'worker_busy'
  }

  if (error instanceof UnknownRepositoryError) {
    return 'unknown_repository'
  }

  return error instanceof InvalidAnswerError ? 'invalid_answer' : undefined
}

export async function withToolErrors<Result>(run: () => Promise<Result>) {
  try {
    return await run()
  } catch (error) {
    const code = codeOf(error)

    if (code === undefined || !(error instanceof Error)) {
      throw error
    }

    throw toolError(code, error.message)
  }
}
