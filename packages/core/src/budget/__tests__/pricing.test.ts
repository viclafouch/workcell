import { describe, expect, it } from 'vitest'
import { createModelPricing } from '#/budget/pricing.ts'

const COMPLETION_TOKENS = 10_000

const pricing = createModelPricing({
  'tiered-model': {
    input: 1,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2,
    longPrompt: {
      overTokens: 100_000,
      input: 5,
      output: 50,
      cacheRead: 0.5,
      cacheWrite: 10
    }
  }
})

describe('the price of a model call', () => {
  it.each([
    { promptTokens: 100_000, costUsd: 0.175 },
    { promptTokens: 100_001, costUsd: 0.875_005 }
  ])(
    'charges $costUsd dollars for a prompt of $promptTokens tokens',
    ({ promptTokens, costUsd }) => {
      expect(
        pricing.costOfCall('tiered-model', {
          promptTokens,
          completionTokens: COMPLETION_TOKENS,
          totalTokens: promptTokens + COMPLETION_TOKENS,
          promptTokensDetails: {
            cachedTokens: 50_000,
            cacheWriteTokens: 20_000
          }
        })
      ).toBe(costUsd)
    }
  )
})
