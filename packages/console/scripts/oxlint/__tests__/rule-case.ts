import { expect, test } from 'vitest'

function failureOf(runCase: () => void) {
  try {
    runCase()

    return null
  } catch (error) {
    return error
  }
}

export function ruleCase(name: string, runCase: () => void) {
  test(name, () => {
    expect(failureOf(runCase)).toBeNull()
  })
}
