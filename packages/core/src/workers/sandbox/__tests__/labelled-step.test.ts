import { describe, expect, it } from 'vitest'
import { labelledStep } from '#/workers/sandbox/step-names.ts'

const LABELS = { 'pnpm install': 'Installed the dependencies' }

describe('the label of a setup step', () => {
  it('names a step of one command by the label the project gives it', () => {
    expect(
      labelledStep({ step: 'setup', commands: ['pnpm install'] }, LABELS)
    ).toStrictEqual({
      step: 'setup',
      commands: ['pnpm install'],
      label: 'Installed the dependencies'
    })
  })

  it('keeps a step of several commands, or of an unlabelled one, as it is', () => {
    const parallel = {
      step: 'setup' as const,
      commands: ['pnpm install', 'true']
    }

    expect(labelledStep(parallel, LABELS)).toStrictEqual(parallel)
    expect(labelledStep({ step: 'clone' }, LABELS)).toStrictEqual({
      step: 'clone'
    })
  })
})
