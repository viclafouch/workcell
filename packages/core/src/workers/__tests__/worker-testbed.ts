import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { StreamChunk } from '@tanstack/ai'
import { definePlugin, type HarnessPlugin } from '@tanstack/ai-harness'
import {
  createSecrets,
  defineSandbox,
  defineWorkspace,
  type ProcessOptions,
  type SandboxHandle,
  type SandboxProvider,
  type Secrets
} from '@tanstack/ai-sandbox'
import {
  fakeText,
  type FakeTextAdapter,
  type FakeResponseStep
} from '@tanstack/ai/testing'
import {
  createSandboxInstanceStore,
  createWorkerChangesStore,
  type Database
} from '@workcell/postgres'
import { openTestDatabase } from '@workcell/postgres/testing'
import type { BudgetLimits } from '#/budget/limits.ts'
import type { ModelPricing } from '#/budget/spending.ts'
import type { FeedbackOptions } from '#/feedback/feedback-report.ts'
import { HOST_USER } from '#/host/access.ts'
import { MCP_TOKENS } from '#/mcp-server/__tests__/mcp-client.ts'
import { workerMetadataSchema } from '#/session/metadata.ts'
import type { McpSkillServer } from '#/skills/mcp-skill-source.ts'
import type { WorkerObservability } from '#/telemetry/worker-telemetry.ts'
import { createHostFreeProvider } from '#/testing/host-free-sandbox.ts'
import {
  ROOMY_LIMITS,
  TEST_MAX_RUNNING_TURNS,
  TEST_STARTER
} from '#/testing/test-doubles.ts'
import { openWorkcell } from '#/workcell/open-workcell.ts'
import type { Prebuild } from '#/workers/sandbox/prebuilds.ts'
import type { StepLimitsMs } from '#/workers/sandbox/setup-steps.ts'
import type { OnWorkerStart, WorkerTask } from '#/workers/start/worker-task.ts'
import {
  allowGit,
  bash,
  COLLEAGUE_THREAD_PREFIX,
  ENTRY_SKILL,
  FAKE_MODEL_PRICING,
  finishTask,
  HOST_GIT_IDENTITY,
  MIGRATE_COMMAND,
  ORCHESTRATOR_NAME,
  RECORDING_WORKER_LOGGER,
  REPOSITORY,
  SANDBOX_SECRETS,
  SECOND_REPOSITORY,
  TEST_NAMES,
  WORK_ON_A_BRANCH
} from './worker-fixtures.ts'

function deafToAborts(handle: SandboxHandle) {
  const { exec } = handle.process

  return Object.assign(handle, {
    process: Object.assign(handle.process, {
      exec: (command: string, options?: ProcessOptions) => {
        return exec(command, { ...options, signal: undefined })
      }
    })
  })
}

function ignoringAborts(provider: SandboxProvider): SandboxProvider {
  return {
    ...provider,
    create: async (input) => {
      return deafToAborts(await provider.create(input))
    },
    resume: async (input) => {
      const handle = await provider.resume(input)

      return handle === null ? null : deafToAborts(handle)
    }
  }
}

function workerProviderOf(provider: SandboxProvider, isDeafToAborts: boolean) {
  return isDeafToAborts ? ignoringAborts(provider) : provider
}

type WorkerTestbed = {
  hostFree: Awaited<ReturnType<typeof createHostFreeProvider>>
  skillDir: string
}

const ENTRY_SKILL_TEXT =
  '---\nname: start-ticket\ndescription: Take a Linear ticket to a pull request.\n---\n\nRead the ticket first.\n'

let workerTestbed: WorkerTestbed | null = null

export async function openWorkerTestbed({ hasEntrySkill = false } = {}) {
  const hostFree = await createHostFreeProvider()
  const skillDir = await mkdtemp(join(tmpdir(), 'worker-skills-'))

  if (hasEntrySkill) {
    await mkdir(join(skillDir, ENTRY_SKILL))
    await writeFile(join(skillDir, ENTRY_SKILL, 'SKILL.md'), ENTRY_SKILL_TEXT)
  }

  workerTestbed = { hostFree, skillDir }

  return closeWorkerTestbed
}

function openedWorkerTestbed() {
  if (workerTestbed === null) {
    throw new Error('Open the worker testbed in a beforeAll hook first.')
  }

  return workerTestbed
}

export function testbedHostFree() {
  return openedWorkerTestbed().hostFree
}

async function closeWorkerTestbed() {
  const { hostFree, skillDir } = openedWorkerTestbed()
  await hostFree.destroy()
  await rm(skillDir, { recursive: true, force: true })
}

const RELEASE_OF_A_LOG = 'release a log'

export function holdTheReleaseOfALog() {
  const releaseStarts = Promise.withResolvers<null>()
  const releaseGoesOn = Promise.withResolvers<null>()
  let heldThreadId: string | null = null

  return {
    wrapDatabase: (database: Database): Database => {
      return {
        ...database,
        query: async (name, text, values) => {
          const isHeld =
            name === RELEASE_OF_A_LOG &&
            heldThreadId !== null &&
            String(values?.[0]).includes(heldThreadId)

          if (isHeld) {
            releaseStarts.resolve(null)
            await releaseGoesOn.promise
          }

          return database.query(name, text, values)
        }
      }
    },
    holdReleaseOf: (threadId: string) => {
      heldThreadId = threadId

      return releaseStarts.promise
    },
    letReleaseGoOn: () => {
      releaseGoesOn.resolve(null)
    }
  }
}

export function tellToStop(agent: OpenedWorkers, threadId: string) {
  return agent.workers.messageWorker({
    threadId,
    sender: TEST_STARTER,
    inputId: `slack:stop:${threadId}`,
    message: 'Close it.'
  })
}

export async function waitForArchive(agent: OpenedWorkers, threadId: string) {
  const view = await observeWorker(agent, threadId)

  await expect
    .poll(() => {
      return agent.host.sessions.get({ user: HOST_USER, threadId })
    })
    .toMatchObject({ archived: true })
  await expect
    .poll(() => {
      return view.snapshot()
    })
    .toMatchObject({ status: 'idle' })
}

export type OpenedWorkers = Awaited<ReturnType<typeof openWorkers>>

const TITLES_A_TEST_ASKS_FOR = 50

const FAKE_MODEL_ID = 'fake-model'

export const TEST_THREAD_TITLE = 'A test thread'

export function alwaysTitled(
  title = TEST_THREAD_TITLE,
  modelId = FAKE_MODEL_ID
) {
  const titleModel = fakeText({ model: modelId })
  titleModel.setResponses(
    Array.from({ length: TITLES_A_TEST_ASKS_FOR }, () => {
      return { text: title }
    })
  )

  return titleModel
}

type TestbedOrchestratorParams = {
  model: FakeTextAdapter<string>
  provider: SandboxProvider
  librarySecrets?: Secrets
  scope?: string
  limits?: BudgetLimits
  plugins?: readonly HarnessPlugin[]
  title?: HarnessPlugin | null
  skillDirs?: readonly string[]
  skillServers?: readonly McpSkillServer[]
}

function testbedOrchestrator({
  model,
  provider,
  librarySecrets,
  scope,
  limits = ROOMY_LIMITS,
  plugins = [],
  title,
  skillDirs = [],
  skillServers
}: TestbedOrchestratorParams) {
  return {
    model,
    library: {
      sandbox: defineSandbox({
        id: 'worker-test-library',
        provider,
        workspace: defineWorkspace({
          source: { type: 'none' },
          secrets: librarySecrets
        }),
        lifecycle: { reuse: 'thread', snapshot: 'none' }
      }),
      repositories: {},
      pullIntervalMs: 60_000
    },
    name: ORCHESTRATOR_NAME,
    scope,
    limits,
    plugins,
    title,
    skills: { dirs: skillDirs, servers: skillServers }
  }
}

export async function openWorkers(
  url: string,
  responses: FakeResponseStep[],
  {
    idleSandboxMs,
    originUrl,
    setup,
    stepLimitsMs,
    prebuild,
    isDeafToAborts = false,
    secondOriginUrl,
    holdSecondTurnStart = Promise.resolve(null),
    limits = ROOMY_LIMITS,
    orchestratorLimits,
    orchestratorScope,
    model = fakeText(),
    compactionModel = model,
    titleModel = alwaysTitled(TEST_THREAD_TITLE, model.model),
    subagentModel,
    pricing = FAKE_MODEL_PRICING,
    starterIds = [TEST_STARTER.id],
    plugins = [],
    orchestratorPlugins,
    orchestratorTitle,
    orchestratorSkillDirs,
    orchestratorSkillServers,
    skillServers,
    review,
    workerNames = TEST_NAMES,
    maxRunningTurns = TEST_MAX_RUNNING_TURNS,
    observability,
    onWorkerStart,
    sandboxSecrets = createSecrets({
      GH_TOKEN: SANDBOX_SECRETS.GITHUB_TOKEN,
      NPM_TOKEN: SANDBOX_SECRETS.NPM_TOKEN,
      ASSETS_CDN_TOKEN: SANDBOX_SECRETS.ASSETS_CDN_TOKEN
    }),
    librarySecrets,
    feedback,
    withOrchestrator = true,
    wrapDatabase = (database) => {
      return database
    }
  }: {
    idleSandboxMs?: number
    maxRunningTurns?: number
    originUrl?: string
    setup?: string[]
    stepLimitsMs?: StepLimitsMs
    prebuild?: Prebuild
    isDeafToAborts?: boolean
    secondOriginUrl?: string
    holdSecondTurnStart?: Promise<null>
    limits?: BudgetLimits
    orchestratorLimits?: BudgetLimits
    orchestratorScope?: string
    model?: FakeTextAdapter<string>
    compactionModel?: FakeTextAdapter<string>
    titleModel?: FakeTextAdapter<string>
    subagentModel?: FakeTextAdapter<string>
    pricing?: ModelPricing
    starterIds?: readonly string[]
    plugins?: readonly HarnessPlugin[]
    orchestratorPlugins?: readonly HarnessPlugin[]
    orchestratorTitle?: HarnessPlugin | null
    orchestratorSkillDirs?: readonly string[]
    orchestratorSkillServers?: readonly McpSkillServer[]
    skillServers?: readonly McpSkillServer[]
    review?: string
    workerNames?: readonly string[]
    observability?: WorkerObservability
    onWorkerStart?: OnWorkerStart
    sandboxSecrets?: Secrets
    librarySecrets?: Secrets
    withOrchestrator?: boolean
    feedback?: FeedbackOptions
    wrapDatabase?: (database: Database) => Database
  } = {}
) {
  const testbed = openedWorkerTestbed()
  const database = wrapDatabase(openTestDatabase(url))
  model.setResponses(responses)
  const sandbox = defineSandbox({
    id: 'worker-test',
    provider: workerProviderOf(testbed.hostFree.provider, isDeafToAborts),
    workspace: defineWorkspace({
      source:
        originUrl === undefined
          ? { type: 'none' }
          : { type: 'git', url: originUrl, ref: 'dev', depth: 'full' },
      setup,
      secrets: sandboxSecrets
    }),
    lifecycle: { reuse: 'thread', snapshot: 'none' }
  })
  const secondSandbox = defineSandbox({
    id: 'worker-test-second',
    provider: testbed.hostFree.provider,
    workspace: defineWorkspace({
      source:
        secondOriginUrl === undefined
          ? { type: 'none' }
          : { type: 'git', url: secondOriginUrl, ref: 'dev', depth: 'full' }
    }),
    lifecycle: { reuse: 'thread', snapshot: 'none' }
  })
  let turnStarts = 0
  const holdSecondTurn = definePlugin({
    name: 'test/hold-second-turn',
    setup: () => {
      return {
        onTurnStart: async () => {
          turnStarts += 1

          if (turnStarts === 2) {
            await holdSecondTurnStart
          }
        }
      }
    }
  })

  try {
    const workcell = await openWorkcell({
      store: { database, migrateCommand: MIGRATE_COMMAND },
      logger: RECORDING_WORKER_LOGGER,
      models: {
        worker: model,
        subagent: subagentModel,
        compaction: compactionModel,
        title: titleModel,
        pricing
      },
      secrets: {
        ...SANDBOX_SECRETS,
        ...Object.fromEntries(
          MCP_TOKENS.map(({ secretName, value }) => {
            return [secretName, value]
          })
        )
      },
      sandboxes: {
        provider: {
          destroy: testbed.hostFree.provider.destroy,
          list: testbed.hostFree.list
        },
        repositories: {
          [REPOSITORY]: { sandbox, stepLimitsMs, prebuild },
          [SECOND_REPOSITORY]: { sandbox: secondSandbox }
        },
        idleMs: idleSandboxMs
      },
      senders: {
        starterIds,
        isColleagueThread: (threadId) => {
          return threadId.startsWith(COLLEAGUE_THREAD_PREFIX)
        }
      },
      orchestrator: withOrchestrator
        ? testbedOrchestrator({
            model,
            provider: testbed.hostFree.provider,
            librarySecrets,
            scope: orchestratorScope,
            limits: orchestratorLimits,
            plugins: orchestratorPlugins,
            title: orchestratorTitle,
            skillDirs: orchestratorSkillDirs,
            skillServers: orchestratorSkillServers
          })
        : undefined,
      workers: {
        names: workerNames,
        gitIdentity: HOST_GIT_IDENTITY,
        capacity: workerNames.length,
        maxRunningTurns,
        limits,
        skills: { dirs: [testbed.skillDir], servers: skillServers, review },
        plugins: [holdSecondTurn, allowGit, ...plugins],
        onStart: onWorkerStart
      },
      observability,
      feedback,
      mcp: {
        tokens: Object.fromEntries(
          MCP_TOKENS.map(({ secretName, personId }) => {
            return [secretName, personId]
          })
        )
      }
    })

    return {
      ...workcell,
      get orchestrator() {
        return requiredOrchestratorPart(workcell.orchestrator)
      },
      get library() {
        return requiredOrchestratorPart(workcell.library)
      },
      model,
      changes: createWorkerChangesStore(database),
      sandboxInstances: createSandboxInstanceStore(database),
      sandboxKey: (threadId: string) => {
        return sandbox.key({ threadId, runId: threadId })
      },
      crash: async () => {
        await workcell.host.close({ recoverable: true })
        await database.close()
      },
      [Symbol.asyncDispose]: async () => {
        await workcell[Symbol.asyncDispose]()
        await database.close()
      }
    }
  } catch (error) {
    await database.close()
    throw error
  }
}

function requiredOrchestratorPart<Part>(part: Part | undefined) {
  if (part === undefined) {
    throw new Error('This testbed opened its Workcell with no orchestrator.')
  }

  return part
}

export async function liveSandboxKeys() {
  const sandboxes = await testbedHostFree().list()

  return sandboxes.map(({ key }) => {
    return key
  })
}

export async function logTracesOf(url: string, inputId: string) {
  await using database = openTestDatabase(url)
  const [traces] = await database.query<{ count: number }>(
    'count the log traces of an input',
    `SELECT (SELECT count(*) FROM log_records WHERE record LIKE $1)
       + (SELECT count(*) FROM log_offers WHERE input_id = $2) AS count`,
    [`%${inputId}%`, inputId]
  )

  return Number(traces?.count)
}

export async function runFirstTurn(
  agent: OpenedWorkers,
  task: Omit<WorkerTask, 'starter'>
) {
  const worker = await agent.workers.startWorker({
    starter: TEST_STARTER,
    ...task
  })
  await worker.firstTurn

  return worker
}

export async function openBypassSession(
  agent: OpenedWorkers,
  threadId: string
) {
  const session = await agent.host.open(agent.harness, {
    user: TEST_STARTER,
    threadId
  })
  await session.setPluginSetting({ key: 'mode', value: 'bypass' })

  return session
}

export async function observeWorker(agent: OpenedWorkers, threadId: string) {
  return agent.host.observe(agent.harness, { user: HOST_USER, threadId })
}

export async function runWorkerUntilAPersonEndsIt(
  url: string,
  task: Omit<WorkerTask, 'starter'>
) {
  await using agent = await openWorkers(url, [{ text: 'On it.' }, finishTask()])
  const worker = await runFirstTurn(agent, task)
  await tellToStop(agent, worker.threadId)
  await waitForArchive(agent, worker.threadId)

  return worker
}

export async function runWorkerThenStop(
  url: string,
  responses: FakeResponseStep[],
  task: Omit<WorkerTask, 'starter'>
) {
  await using agent = await openWorkers(url, responses)

  return await runFirstTurn(agent, task)
}

export async function runWorkerThenCrash(
  url: string,
  responses: FakeResponseStep[],
  task: Omit<WorkerTask, 'starter'>
) {
  const agent = await openWorkers(url, responses)

  try {
    return await runFirstTurn(agent, task)
  } finally {
    await agent.crash()
  }
}

export async function workOnABranch(
  url: string,
  originUrl: string,
  idleSandboxMs?: number
) {
  await using agent = await openWorkers(
    url,
    [{ text: 'On it.' }, bash(WORK_ON_A_BRANCH), { text: 'Changed.' }],
    { originUrl, idleSandboxMs }
  )
  const worker = await runFirstTurn(agent, {
    repository: REPOSITORY,
    task: 'Work on a branch.'
  })
  await using session = await openBypassSession(agent, worker.threadId)
  await session.send('Change the files.')

  return worker
}

export async function endStateOf(agent: OpenedWorkers, threadId: string) {
  const entry = await agent.host.sessions.get({ user: HOST_USER, threadId })
  const sandboxKeys = await liveSandboxKeys()
  const savedChanges = await agent.changes.load(threadId)
  const sandboxRecord = await agent.sandboxInstances.get(
    agent.sandboxKey(threadId)
  )

  return {
    archived: entry?.archived,
    report: workerMetadataSchema.parse(entry?.metadata).report,
    hasSandbox: sandboxKeys.includes(agent.sandboxKey(threadId)),
    hasSandboxRecord: sandboxRecord !== null,
    hasSavedChanges: savedChanges !== undefined
  }
}

export async function outcomeOf(agent: OpenedWorkers, threadId: string) {
  const entry = await agent.host.sessions.get({ user: HOST_USER, threadId })

  return workerMetadataSchema.parse(entry?.metadata).outcome
}

export const ORCHESTRATOR_THREAD = 'slack/CTEST/1.0001'

export async function askOrchestrator(
  agent: OpenedWorkers,
  {
    user = TEST_STARTER,
    threadId = ORCHESTRATOR_THREAD,
    inputId = 'slack:CTEST:1.0001',
    message = 'What runs?'
  } = {}
) {
  const events: StreamChunk[] = []
  const answer = await agent.orchestrator.ask({
    threadId,
    user,
    inputId,
    message,
    onEvent: (event) => {
      events.push(event)
    }
  })

  return { ...answer, events }
}
