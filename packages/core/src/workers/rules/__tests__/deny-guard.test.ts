import { beforeAll, describe, expect, it } from 'vitest'
import {
  definePlugin,
  PermissionResources,
  type PermissionMode
} from '@tanstack/ai-harness'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { runWorkerToolCall } from '#/testing/tool-call.ts'
import { commandDenialItems } from '#/workers/rules/deny-guard.ts'
import { denyCommands } from '#/workers/rules/permission-rules.ts'

const RULE_DENIAL = 'denied_by_rule: A permission rule denies this tool.'

const SLOW_SUITE_REASON =
  'The slow suite runs in CI only: run vitest run in the folder of the package.'

const denySlowSuite = definePlugin({
  name: 'test/deny-slow-suite',
  setup: () => {
    return {
      contribute: commandDenialItems(
        denyCommands(SLOW_SUITE_REASON, ['pnpm test'])
      )
    }
  }
})

const unreadableCommands = definePlugin({
  name: 'test/unreadable-commands',
  setup: () => {
    return {
      contribute: [
        PermissionResources.item({
          bash: {
            commands: () => {
              throw new Error('The command cannot be read.')
            }
          }
        })
      ]
    }
  }
})

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

function runBash(command: string, mode: PermissionMode) {
  return runWorkerToolCall({
    hostFree,
    toolCall: { name: 'bash', input: { command } },
    mode
  })
}

describe('the refusals of the deny guard', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox({})

    return async () => {
      await hostFree.destroy()
    }
  })

  it.each([
    ['sudo ls', 'acceptEdits', 'no root and no Docker'],
    ['docker ps', 'bypass', 'no root and no Docker'],
    ['git push origin main', 'acceptEdits', 'git push origin <your-branch>'],
    [
      'git push --force origin task-1-fix',
      'bypass',
      'git push origin <your-branch>'
    ]
  ] as const)(
    'tells why %s is refused in %s mode, and what to do instead',
    async (command, mode, reason) => {
      const run = await runBash(command, mode)

      expect(run.result).toContain(RULE_DENIAL)
      expect(run.result).toContain(reason)
    }
  )

  it.each(['acceptEdits', 'bypass'] as const)(
    'refuses a command that a plugin denies with its reason, and tells that reason, in %s mode',
    async (mode) => {
      const run = await runWorkerToolCall({
        hostFree,
        toolCall: { name: 'bash', input: { command: 'pnpm test' } },
        mode,
        plugins: [denySlowSuite]
      })

      expect(run.result).toContain(RULE_DENIAL)
      expect(run.result).toContain(SLOW_SUITE_REASON)
    }
  )

  it('keeps the plain refusal when the reason of a denied call cannot be read', async () => {
    const run = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'bash', input: { command: 'ls' } },
      mode: 'bypass',
      plugins: [unreadableCommands]
    })

    expect(run.result).toContain(RULE_DENIAL)
  })
})
