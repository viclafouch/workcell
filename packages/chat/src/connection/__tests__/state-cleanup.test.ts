import { describe, expect, it, vi } from 'vitest'
import { SILENT_CHAT_LOGGER } from '#/__tests__/test-doubles.ts'
import { createStateCleanup } from '#/connection/state-cleanup.ts'

const ONE_FULL_BATCH = 1_000

const CALLS_UNTIL_NO_ROW_IS_LEFT = 3

describe('the cleanup of the chat state', () => {
  it('deletes every expired row at the start, one batch after the other', async () => {
    const cleanup = vi
      .fn<() => Promise<number>>()
      .mockResolvedValueOnce(ONE_FULL_BATCH)
      .mockResolvedValueOnce(1)
      .mockResolvedValue(0)

    await using _cleaning = createStateCleanup({
      state: { cleanup },
      logger: SILENT_CHAT_LOGGER
    }).start()

    await expect
      .poll(() => {
        return cleanup.mock.calls.length
      })
      .toBe(CALLS_UNTIL_NO_ROW_IS_LEFT)
  })

  it('leaves the host up when the database refuses', async () => {
    const logged: string[] = []
    const cleaning = createStateCleanup({
      state: {
        cleanup: async () => {
          throw new Error('The database is away.')
        }
      },
      logger: {
        child: () => {
          return {
            error: (_details, message) => {
              logged.push(message)
            }
          }
        }
      }
    }).start()

    await cleaning[Symbol.asyncDispose]()

    expect(logged).toStrictEqual([
      'expired chat rows not deleted: the next pass deletes them'
    ])
  })
})
