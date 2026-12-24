import { assert, beforeAll, describe, expect, it } from 'vitest'
import type { createSecrets } from '@tanstack/ai-sandbox'
import {
  createDatabase,
  createMigratedDatabase
} from '@workcell/postgres/testing'
import { startSkillServer } from '#/skills/__tests__/skill-server.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  DuplicateSandboxPackageError,
  SchemaBehindError,
  SkillPrefixConflictError
} from '#/workcell/start-checks.ts'
import {
  MIGRATE_COMMAND,
  REPOSITORY
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'

type SecretsModule = { createSecrets: typeof createSecrets }

function matchIsSecretsModule(module: unknown): module is SecretsModule {
  return (
    typeof module === 'object' &&
    module !== null &&
    'createSecrets' in module &&
    typeof module.createSecrets === 'function'
  )
}

async function secretsOfASecondSandboxCopy(values: Record<string, string>) {
  const secretsModule = new URL(
    'secrets.js',
    import.meta.resolve('@tanstack/ai-sandbox')
  )
  const secondCopy: unknown = await import(`${secretsModule.href}?second-copy`)

  if (!matchIsSecretsModule(secondCopy)) {
    throw new Error(`${secretsModule.href} no longer exports createSecrets.`)
  }

  return secondCopy.createSecrets(values)
}

describe('the start of a Workcell', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('refuses a schema with a pending migration, and names the command that applies it', async () => {
    const url = await createDatabase()

    const refusal = await openWorkers(url, []).catch((error: unknown) => {
      return error
    })

    assert.instanceOf(refusal, SchemaBehindError)

    expect(refusal.message).toContain(MIGRATE_COMMAND)
    expect(refusal.details.pendingMigrations).toContain(
      '1794503522675_sandbox-instances'
    )
  })

  it('refuses a repository sandbox whose secrets come from a second copy of the sandbox package, and names the fix', async () => {
    const url = await createMigratedDatabase()

    const refusal = await openWorkers(url, [], {
      sandboxSecrets: await secretsOfASecondSandboxCopy({ GH_TOKEN: 'token' })
    }).catch((error: unknown) => {
      return error
    })

    assert.instanceOf(refusal, DuplicateSandboxPackageError)

    expect(refusal.message).toContain('another copy of @tanstack/ai-sandbox')
    expect(refusal.message).toContain('why --recursive @tanstack/ai-sandbox')
    expect(refusal.details.sandboxIds).toStrictEqual(['worker-test'])
    expect(refusal.details.coreCopy).toContain('ai-sandbox')
  })

  it('refuses a library sandbox whose secrets come from a second copy of the sandbox package', async () => {
    const url = await createMigratedDatabase()

    const refusal = await openWorkers(url, [], {
      librarySecrets: await secretsOfASecondSandboxCopy({ GH_TOKEN: 'token' })
    }).catch((error: unknown) => {
      return error
    })

    assert.instanceOf(refusal, DuplicateSandboxPackageError)

    expect(refusal.details.sandboxIds).toStrictEqual(['worker-test-library'])
  })

  it('refuses one skill prefix given to two different servers, and names the prefix', async () => {
    const url = await createMigratedDatabase()
    const workerServer = await startSkillServer()
    const orchestratorServer = await startSkillServer()

    const refusal = await openWorkers(url, [], {
      skillServers: [{ prefix: 'team', server: workerServer.connect }],
      orchestratorSkillServers: [
        { prefix: 'team', server: orchestratorServer.connect }
      ]
    }).catch((error: unknown) => {
      return error
    })

    assert.instanceOf(refusal, SkillPrefixConflictError)

    expect(refusal.message).toContain('team')
    expect(refusal.details.prefix).toBe('team')
  })

  it('opens with one skill prefix given twice to the same server at a URL', async () => {
    const url = await createMigratedDatabase()

    await using agent = await openWorkers(url, [], {
      skillServers: [
        { prefix: 'team', server: new URL('http://127.0.0.1:1/mcp') }
      ],
      orchestratorSkillServers: [
        { prefix: 'team', server: new URL('http://127.0.0.1:1/mcp') }
      ]
    })

    await expect(agent.viewWorkers()).resolves.toStrictEqual([])
  })

  it('opens with no orchestrator and no library, and a worker still takes its task', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      withOrchestrator: false
    })

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.'
    })
    await worker.firstTurn

    expect(worker.name).toBe('Alpha')
    expect(() => {
      return agent.orchestrator
    }).toThrow('This testbed opened its Workcell with no orchestrator.')
    await expect(agent.listRecentFeedback()).resolves.toStrictEqual([])
  })
})
