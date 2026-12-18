import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineWorkspace, type SandboxConfig } from '@tanstack/ai-sandbox'
import { fakeText, type FakeResponseStep } from '@tanstack/ai/testing'
import { createModelPricing, openWorkcell } from '@workcell/core'
import {
  createHostFreeSandbox,
  SILENT_HOST_LOGGER,
  TEST_STARTER
} from '@workcell/core/testing'
import { openTestDatabase } from '@workcell/postgres/testing'
import type { EvalCase } from '#/cases/eval-case.ts'
import type { OpenTrialWorkcell } from '#/trial/worker-harness.ts'

const SILENT_LOGGER = {
  child: () => {
    return SILENT_HOST_LOGGER
  }
}

const TRIAL_REPOSITORY = 'acme/app'

const ROOMY_LIMITS = { maxCostUsd: 100 }

const FREE_PRICING = createModelPricing({
  'fake-model': { input: 0, output: 0 }
})

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

export async function createOrigin() {
  const origin = await mkdtemp(join(tmpdir(), 'trial-origin-'))
  git(origin, 'init', '--quiet', '--initial-branch', 'main')
  git(origin, 'config', 'user.email', 'person@example.com')
  git(origin, 'config', 'user.name', 'A person')
  await writeFile(join(origin, 'greeting.txt'), 'hello\n')
  git(origin, 'add', '.')
  git(origin, 'commit', '--quiet', '-m', 'Say hello')
  const baseCommit = git(origin, 'rev-parse', 'HEAD')
  await writeFile(join(origin, 'greeting.txt'), 'hello there\n')
  git(origin, 'commit', '--quiet', '-am', 'Say more')

  return {
    url: origin,
    baseCommit,
    branches: () => {
      return git(origin, 'branch', '--format=%(refname:short)').split('\n')
    },
    [Symbol.asyncDispose]: async () => {
      await rm(origin, { recursive: true, force: true })
    }
  }
}

export function greetingCase(baseCommit: string, verifier: string): EvalCase {
  return {
    name: 'say-hi',
    instruction: 'Change the greeting to hi.\n',
    repository: TRIAL_REPOSITORY,
    baseCommit,
    pullRequest: 'https://github.com/acme/app/pull/1',
    threadId: 'thread-of-the-task',
    outcome: { value: 'flawed', costUsd: 1 },
    solution: '',
    verifier
  }
}

export async function openTrialTestbed(databaseUrl: string) {
  const hostFree = await createHostFreeSandbox()

  const sandboxAt = (originUrl: string): SandboxConfig => {
    return {
      id: 'trial-test',
      provider: hostFree.provider,
      workspace: defineWorkspace({
        source: { type: 'git', url: originUrl, ref: 'main', depth: 'full' }
      }),
      lifecycle: { reuse: 'thread', snapshot: 'none' }
    }
  }

  const openTrialWorkcell = (
    responses: FakeResponseStep[]
  ): OpenTrialWorkcell => {
    return async ({ sandboxes, plugins, permissionMode }) => {
      const model = fakeText()
      model.setResponses(responses)
      const database = openTestDatabase(databaseUrl)
      const workcell = await openWorkcell({
        store: { database, migrateCommand: 'pnpm db:migrate' },
        logger: SILENT_LOGGER,
        models: { worker: model, compaction: model, pricing: FREE_PRICING },
        secrets: {},
        sandboxes: {
          provider: {
            destroy: hostFree.provider.destroy,
            list: hostFree.list
          },
          repositories: sandboxes
        },
        senders: {
          starterIds: [TEST_STARTER.id],
          isColleagueThread: () => {
            return false
          }
        },
        workers: {
          names: ['Alpha'],
          gitIdentity: {
            name: 'Host Developer',
            email: 'host@example.com',
            coAuthorEmail: 'noreply@example.com'
          },
          capacity: 1,
          maxRunningTurns: 2,
          limits: ROOMY_LIMITS,
          skills: { dirs: [] },
          plugins,
          permissionMode
        }
      })

      return {
        ...workcell,
        [Symbol.asyncDispose]: async () => {
          await workcell[Symbol.asyncDispose]()
          await database.close()
        }
      }
    }
  }

  return {
    sandboxAt,
    openTrialWorkcell,
    [Symbol.asyncDispose]: async () => {
      await hostFree.destroy()
    }
  }
}
