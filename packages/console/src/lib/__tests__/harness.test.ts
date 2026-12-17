import { describe, expect, it, vi } from 'vitest'
import { createSessionView } from '@tanstack/ai-harness/view'
import { createReadOnlySource } from '#/lib/harness.ts'

function holdEveryRead() {
  const signals: AbortSignal[] = []
  const fetchSpy = vi.fn<typeof fetch>((_input, init) => {
    const signal = init?.signal

    if (signal) {
      signals.push(signal)
    }

    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new Error('The read was aborted.'))
      })
    })
  })
  vi.stubGlobal('fetch', fetchSpy)

  return { signals }
}

describe('the read-only source of a session view', () => {
  it('stops its reads once the view is disposed', async () => {
    const { signals } = holdEveryRead()
    const view = createSessionView(
      createReadOnlySource({ harness: 'worker', threadId: 'thread-1' })
    )
    void view.ready.catch(() => {})
    await vi.waitFor(() => {
      expect(signals.length).toBeGreaterThan(0)
    })

    view.dispose()

    expect(
      signals.every((signal) => {
        return signal.aborted
      })
    ).toBe(true)
  })
})
