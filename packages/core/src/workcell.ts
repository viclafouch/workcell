import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import type { AnyTextAdapter, ReasoningOption } from '@tanstack/ai'
import {
  createHarnessHost,
  type HarnessHost,
  type HarnessHostOptions,
  type HarnessPlugin,
  type PermissionMode
} from '@tanstack/ai-harness'
import { title } from '@tanstack/ai-harness/plugins'
import {
  resolveAllSecrets,
  type SandboxDefinition,
  type Secrets
} from '@tanstack/ai-sandbox'
import type { ModelPricing } from './budget/budget.ts'
import type { BudgetLimits } from './budget/limits.ts'
import type { FeedbackOptions } from './feedback/feedback.ts'
import { openWorkcellFeedback } from './feedback/workcell-feedback.ts'
import { sendFiles, type ReadAgentFile } from './files/send-files.ts'
import { HOST_USER, workcellAccess } from './host/access.ts'
import {
  acceptAllowedSenders,
  isStarterIn,
  type AcceptAllowedSendersParams
} from './host/allowed-senders.ts'
import { readOnlyCredentials } from './host/read-only-credentials.ts'
import { StartRefusalError } from './host/start-refusal.ts'
import { toTanStackLogger, type LeveledLog } from './host/tanstack-logger.ts'
import { waitUntilReady } from './host/wait-until-ready.ts'
import {
  createMessageReader,
  type MessageFileOptions
} from './inputs/message-files.ts'
import {
  mcpPeople,
  mcpServerOpener,
  type McpServerOptions
} from './mcp-server/mcp-server.ts'
import { mcpServers, type McpServers } from './mcp/mcp-servers.ts'
import { defineOrchestratorHarness } from './orchestrator/orchestrator-harness.ts'
import { createOrchestrator } from './orchestrator/orchestrator.ts'
import { createWaysIn } from './orchestrator/ways-in.ts'
import {
  createLibrarySandbox,
  type LibraryRepositories
} from './sandbox/library-sandbox.ts'
import { openScheduledWork } from './schedules/scheduled-work.ts'
import type { Schedule } from './schedules/schedules.ts'
import { workerMetadataSchema } from './session/metadata.ts'
import type { McpSkillServer } from './skills/mcp-skill-source.ts'
import { servedSkills } from './skills/served-skills.ts'
import {
  openWorkcellSkills,
  type WorkcellSkills
} from './skills/workcell-skills.ts'
import type { Database } from './store/database.ts'
import { createHarnessPersistence } from './store/harness-persistence.ts'
import { createSandboxInstanceStore } from './store/sandbox-instance-store.ts'
import type { SentFileStore } from './store/sent-file-store.ts'
import { createWorkerChangesStore } from './store/worker-changes-store.ts'
import {
  workcellTracer,
  type WorkerObservability
} from './telemetry/worker-telemetry.ts'
import { defineWorkerHarness } from './workers/harness.ts'
import type { WorkerIdentityEnvParams } from './workers/identity.ts'
import {
  createWorkerLifecycle,
  type ListedSandboxProvider,
  type RepositorySandboxes
} from './workers/lifecycle.ts'
import { createPrebuilds } from './workers/prebuilds.ts'
import { destroyWorkerSandboxes } from './workers/stop-sandboxes.ts'
import { createWorkerActivity } from './workers/worker-activity.ts'
import {
  boardReader,
  openWorkerBoard,
  type WorkerSources
} from './workers/worker-board.ts'
import { createWorkerSandbox } from './workers/worker-sandbox.ts'
import { createWorkerView } from './workers/worker-view-reader.ts'
import { createWorkers, type OnWorkerStart } from './workers/workers.ts'

const FINISHED_TASK_DAYS = 7

type WorkcellLogger = {
  child: (bindings: Record<string, unknown>) => LeveledLog
}

type OrchestratorOptions = {
  model: AnyTextAdapter
  reasoning?: ReasoningOption
  library: {
    sandbox: SandboxDefinition
    repositories: LibraryRepositories
    mapFolders?: readonly string[]
    pullIntervalMs: number
  }
  name: string
  limits: BudgetLimits
  plugins: readonly HarnessPlugin[]
  title?: HarnessPlugin | null
  scope?: string
  skills?: {
    dirs: readonly string[]
    servers?: readonly McpSkillServer[]
  }
  mcpServers?: McpServers
}

type OpenWorkcellParams = {
  database: Database
  migrateCommand: string
  logger: WorkcellLogger
  models: {
    worker: AnyTextAdapter
    compaction: AnyTextAdapter
    title?: AnyTextAdapter
    subagent?: AnyTextAdapter
    reasoning?: ReasoningOption
  }
  pricing: ModelPricing
  secrets: Readonly<Record<string, string>>
  sandboxes: RepositorySandboxes
  sandboxProvider: ListedSandboxProvider
  senders: AcceptAllowedSendersParams
  gitIdentity: WorkerIdentityEnvParams
  workerNames: readonly string[]
  skills: {
    dirs: readonly string[]
    servers?: readonly McpSkillServer[]
    review?: string
  }
  defaultLimits: BudgetLimits
  plugins: readonly HarnessPlugin[]
  capacity: number
  maxRunningTurns: number
  mcpServers?: McpServers
  finishedTaskDays?: number
  permissionMode?: PermissionMode
  idleSandboxMs?: number
  observability?: WorkerObservability
  onWorkerStart?: OnWorkerStart
  messageFiles?: MessageFileOptions
  sentFiles?: SentFileStore
  feedback?: FeedbackOptions
  orchestrator?: OrchestratorOptions
  mcp?: McpServerOptions
  schedules?: readonly Schedule[]
}

export class SchemaBehindError extends StartRefusalError {
  constructor(pendingMigrations: readonly string[], migrateCommand: string) {
    super(
      `The database schema is behind the code: ${pendingMigrations.join(', ')} never ran. Run ${migrateCommand}, then start again.`,
      { pendingMigrations }
    )
    this.name = 'SchemaBehindError'
  }
}

export class DuplicateSandboxPackageError extends StartRefusalError {
  constructor(sandboxIds: readonly string[]) {
    super(
      `The core cannot read the workspace secrets of ${sandboxIds.join(', ')}: they come from another copy of @tanstack/ai-sandbox than the one the core loads. Two copies install when the project resolves a peer of TanStack to another version than Workcell does, such as an optional peer of Vite. List each copy and the peers that split it with the \`why\` command of your package manager, such as \`pnpm why --recursive @tanstack/ai-sandbox\`, pin those peers to one version, then install again.`,
      {
        sandboxIds,
        coreCopy: fileURLToPath(import.meta.resolve('@tanstack/ai-sandbox'))
      }
    )
    this.name = 'DuplicateSandboxPackageError'
  }
}

export class SkillPrefixConflictError extends StartRefusalError {
  constructor(prefix: string) {
    super(
      `Two different skill servers share the prefix ${prefix}: give each prefix one server, or each server its own prefix.`,
      { prefix }
    )
    this.name = 'SkillPrefixConflictError'
  }
}

function isSameSkillServer(
  first: McpSkillServer['server'],
  second: McpSkillServer['server']
) {
  if (first instanceof URL && second instanceof URL) {
    return first.href === second.href
  }

  return isDeepStrictEqual(first, second)
}

function requireOneServerPerPrefix(servers: readonly McpSkillServer[]) {
  const conflict = servers.find((server, index) => {
    return servers.slice(0, index).some((earlier) => {
      return (
        earlier.prefix === server.prefix &&
        !isSameSkillServer(earlier.server, server.server)
      )
    })
  })

  if (conflict !== undefined) {
    throw new SkillPrefixConflictError(conflict.prefix)
  }
}

function isReadableByTheCore(secrets: Secrets) {
  try {
    resolveAllSecrets(secrets)

    return true
  } catch {
    return false
  }
}

function requireOneSandboxPackage(sandboxes: readonly SandboxDefinition[]) {
  const unreadableIds = sandboxes.flatMap(({ id, workspace }) => {
    return workspace?.secrets === undefined ||
      isReadableByTheCore(workspace.secrets)
      ? []
      : [id]
  })

  if (unreadableIds.length > 0) {
    throw new DuplicateSandboxPackageError(unreadableIds)
  }
}

async function requireCurrentSchema(
  database: Database,
  migrateCommand: string,
  log: LeveledLog
) {
  await waitUntilReady(
    'database',
    async () => {
      return database.query('host-start', 'SELECT 1')
    },
    log
  )
  const pendingMigrations = await database.pendingMigrations()

  if (pendingMigrations.length > 0) {
    throw new SchemaBehindError(pendingMigrations, migrateCommand)
  }
}

type CheckStartConfigParams = Pick<
  OpenWorkcellParams,
  'sandboxes' | 'skills' | 'secrets'
> & {
  orchestratorOptions: OrchestratorOptions | undefined
  workerMcpServers: McpServers
}

function checkStartConfig({
  sandboxes,
  orchestratorOptions,
  skills,
  workerMcpServers,
  secrets
}: CheckStartConfigParams) {
  requireOneSandboxPackage([
    ...Object.values(sandboxes).map(({ sandbox }) => {
      return sandbox
    }),
    ...(orchestratorOptions === undefined
      ? []
      : [orchestratorOptions.library.sandbox])
  ])
  const skillServers = [
    ...(skills.servers ?? []),
    ...(orchestratorOptions?.skills?.servers ?? [])
  ]
  requireOneServerPerPrefix(skillServers)

  return {
    skillsConfig: {
      projectServers: skillServers,
      workerHands: workerMcpServers,
      orchestratorHands: orchestratorOptions?.mcpServers ?? {},
      secrets
    },
    workerMcp: mcpServers({
      servers: workerMcpServers,
      secrets,
      unruledWrite: 'deny'
    }),
    orchestratorMcp: mcpServers({
      servers: orchestratorOptions?.mcpServers ?? {},
      secrets,
      unruledWrite: 'ask'
    })
  }
}

type OrchestratorHarnessParams = Parameters<typeof defineOrchestratorHarness>[0]

type OpenOrchestratorParams = {
  options: OrchestratorOptions
  library: ReturnType<typeof createLibrarySandbox>
  shared: Pick<
    OrchestratorHarnessParams,
    | 'workers'
    | 'waysIn'
    | 'viewWorkers'
    | 'isStarter'
    | 'repositories'
    | 'pricing'
    | 'feedback'
    | 'observability'
  >
  host: HarnessHost
  skillSourcesOf: WorkcellSkills['orchestrator']
  compactionAdapter: AnyTextAdapter
  titleModel: AnyTextAdapter
  sendFilesFrom: (readFile: ReadAgentFile) => HarnessPlugin[]
  readMessage: ReturnType<typeof createMessageReader>
  mcpPlugins: readonly HarnessPlugin[]
  logger: WorkcellLogger
}

function openOrchestrator({
  options: {
    model,
    reasoning,
    name,
    scope,
    limits,
    plugins,
    title: titlePlugin,
    skills
  },
  library,
  shared,
  host,
  skillSourcesOf,
  compactionAdapter,
  titleModel,
  sendFilesFrom,
  readMessage,
  mcpPlugins,
  logger
}: OpenOrchestratorParams) {
  const harness = defineOrchestratorHarness({
    ...shared,
    name,
    scope,
    limits,
    skills: {
      dirs: skills?.dirs ?? [],
      sources: skillSourcesOf(skills?.servers)
    },
    plugins: [
      ...mcpPlugins,
      ...plugins,
      ...sendFilesFrom(async (_threadId, path) => {
        return library.readFile(path)
      })
    ],
    adapter: model,
    reasoning,
    compactionAdapter,
    titlePlugin:
      titlePlugin === undefined ? title({ adapter: titleModel }) : titlePlugin,
    library
  })

  return createOrchestrator({ host, harness, readMessage, logger })
}

function prebuildsOf(sandboxes: RepositorySandboxes) {
  return Object.fromEntries(
    Object.entries(sandboxes).flatMap(([repository, { prebuild }]) => {
      return prebuild === undefined ? [] : [[repository, prebuild]]
    })
  )
}

function requireModelPrices(
  pricing: ModelPricing,
  models: OpenWorkcellParams['models'],
  orchestratorOptions: OrchestratorOptions | undefined
) {
  const subagentModel = models.subagent ?? models.worker
  const titleModel = models.title ?? models.compaction
  pricing.requirePrices([
    models.worker.model,
    models.compaction.model,
    titleModel.model,
    subagentModel.model
  ])
  if (orchestratorOptions !== undefined) {
    pricing.requirePrices([orchestratorOptions.model.model])
  }

  return { subagentModel, titleModel }
}

type CreateWorkcellHostParams = Pick<
  OpenWorkcellParams,
  'senders' | 'mcp' | 'secrets' | 'database' | 'logger'
> & {
  observability: HarnessHostOptions['observability']
}

function createWorkcellHost({
  senders,
  mcp,
  secrets,
  database,
  logger,
  observability
}: CreateWorkcellHostParams) {
  const persistence = createHarnessPersistence({
    database,
    logger: logger.child({ module: 'store' })
  })
  const host = createHarnessHost({
    access: workcellAccess({
      ...senders,
      personOfToken: mcp === undefined ? undefined : mcpPeople(mcp, secrets)
    }),
    acceptInput: acceptAllowedSenders(senders),
    observability,
    persistence,
    credentials: readOnlyCredentials(secrets),
    logger: toTanStackLogger(logger.child({ module: 'harness' }))
  })

  return { host, metadata: persistence.stores.metadata }
}

export async function openWorkcell({
  database,
  migrateCommand,
  logger,
  models,
  pricing,
  secrets,
  sandboxes,
  sandboxProvider,
  senders,
  orchestrator: orchestratorOptions,
  gitIdentity,
  workerNames,
  skills,
  defaultLimits,
  plugins,
  mcpServers: workerMcpServers = {},
  permissionMode = 'acceptEdits',
  capacity,
  maxRunningTurns,
  finishedTaskDays = FINISHED_TASK_DAYS,
  idleSandboxMs,
  observability,
  onWorkerStart,
  messageFiles,
  sentFiles,
  feedback,
  mcp,
  schedules = []
}: OpenWorkcellParams) {
  const { skillsConfig, workerMcp, orchestratorMcp } = checkStartConfig({
    sandboxes,
    orchestratorOptions,
    skills,
    workerMcpServers,
    secrets
  })
  const workcellFeedback = openWorkcellFeedback({ feedback, sandboxes })
  const startLog = logger.child({ module: 'host' })
  await requireCurrentSchema(database, migrateCommand, startLog)
  const { subagentModel, titleModel } = requireModelPrices(
    pricing,
    models,
    orchestratorOptions
  )

  const isStarter = isStarterIn(senders.starterIds)
  const filesLog = logger.child({ module: 'files' })
  const messageReaderOf = (model: AnyTextAdapter) => {
    return createMessageReader({
      modalities: model.inputModalities,
      options: messageFiles,
      logger: filesLog
    })
  }
  const secretValues = Object.values(secrets)
  const sendFilesFrom = (readFile: ReadAgentFile) => {
    return sentFiles === undefined
      ? []
      : [sendFiles({ sentFiles, readFile, secretValues })]
  }
  const activity = createWorkerActivity({ pricing, secretValues })
  const tracer = workcellTracer(observability)
  const { host, metadata } = createWorkcellHost({
    senders,
    mcp,
    secrets,
    database,
    logger,
    observability: { tracer, onOperation: activity.onOperation }
  })
  const workcellSkills = openWorkcellSkills({
    ...skillsConfig,
    store: metadata,
    log: logger.child({ module: 'skills' })
  })
  const repositoryOf = async (threadId: string) => {
    const entry = await host.sessions.get({ user: HOST_USER, threadId })

    return workerMetadataSchema.parse(entry?.metadata).repository
  }
  const instances = createSandboxInstanceStore(database)
  const prebuilds = createPrebuilds({
    prebuilds: prebuildsOf(sandboxes),
    logger
  })
  const workerSandbox = createWorkerSandbox({
    sandboxes,
    prebuildReady: async (threadId, signal) => {
      await prebuilds.ready(await repositoryOf(threadId), signal)
    },
    repositoryOf,
    listSandboxes: sandboxProvider.list,
    instances,
    changes: createWorkerChangesStore(database),
    gitIdentity,
    logger
  })
  const library =
    orchestratorOptions === undefined
      ? undefined
      : createLibrarySandbox({
          ...orchestratorOptions.library,
          listSandboxes: sandboxProvider.list,
          instances,
          logger
        })
  const sharedSandboxKeys = library === undefined ? [] : [library.key]
  const lifecycle = createWorkerLifecycle({
    host,
    sandboxes,
    sandboxProvider,
    sharedSandboxKeys,
    workerSandbox,
    logger,
    secretValues,
    maxRunningTurns,
    budget: { pricing, defaultLimits },
    tracer,
    idleSandboxMs
  })
  const repositories = Object.keys(sandboxes)
  const scheduledWork = openScheduledWork({
    host,
    adapter: subagentModel,
    schedules,
    isStarter,
    repositories,
    workcellSkills,
    logger: logger.child({ module: 'schedules' })
  })
  const workerSkills = scheduledWork.withRetroSkill({
    ...skills,
    sources: workcellSkills.worker(skills.servers)
  })
  const harness = defineWorkerHarness({
    adapter: models.worker,
    reasoning: models.reasoning,
    compactionAdapter: models.compaction,
    subagentAdapter: subagentModel,
    workspace: workerSandbox.workspace,
    lifecycle: lifecycle.plugin,
    skills: workerSkills,
    secretValues: [...secretValues, ...workerSandbox.secretValues],
    pricing,
    defaultLimits,
    plugins: [
      activity.plugin,
      workerSandbox.plugin,
      workerSandbox.branchPlugin,
      ...sendFilesFrom(workerSandbox.readFile),
      ...workerMcp,
      scheduledWork.retroPlugin,
      ...plugins
    ],
    feedback: workcellFeedback.options,
    observability
  })
  const workers = createWorkers({
    host,
    harness,
    lifecycle,
    isStarter,
    repositories,
    workerNames,
    permissionMode,
    logger,
    readMessage: messageReaderOf(models.worker),
    capacity,
    model: String(models.worker.model),
    servesSkill: servedSkills(workerSkills),
    onWorkerStart
  })
  const waysIn = createWaysIn()
  const workerSources = {
    host,
    harness,
    finishedTaskDays,
    lifecycle,
    activity,
    workerSandbox
  } satisfies WorkerSources
  const workerView = createWorkerView({
    ...workerSources,
    readWorkers: workers.readWorkers,
    readFinishedWorkers: workers.readFinishedWorkers,
    pricing,
    defaultLimits,
    secretValues
  })
  const board = openWorkerBoard({ ...workerSources, workerView, logger })
  const viewWorkers = boardReader(board)
  const orchestrator =
    orchestratorOptions === undefined || library === undefined
      ? undefined
      : openOrchestrator({
          options: orchestratorOptions,
          library,
          shared: {
            workers,
            waysIn,
            viewWorkers,
            isStarter,
            repositories,
            pricing,
            feedback: workcellFeedback.options,
            observability
          },
          host,
          skillSourcesOf: workcellSkills.orchestrator,
          compactionAdapter: models.compaction,
          titleModel,
          sendFilesFrom,
          readMessage: messageReaderOf(orchestratorOptions.model),
          mcpPlugins: orchestratorMcp,
          logger
        })
  await waitUntilReady('sandbox provider', sandboxProvider.list, startLog)
  prebuilds.start()
  await workers.recover()
  const agentHarnesses = [harness, orchestrator?.harness]
  await scheduledWork.start(workers.startWorker, agentHarnesses)

  return {
    host,
    harness,
    workers,
    waysIn,
    library,
    orchestrator,
    openMcpServer: mcpServerOpener({
      mcp,
      orchestrator,
      host,
      workers,
      viewWorkers
    }),
    board,
    ...workerView,
    viewWorkers,
    finishedTaskDays,
    listRecentFeedback: workcellFeedback.recentReader(host, agentHarnesses),
    [Symbol.asyncDispose]: async () => {
      await scheduledWork[Symbol.asyncDispose]()
      await board.cleanup()
      await host.close({ recoverable: true })
      await prebuilds[Symbol.asyncDispose]()
      await workcellSkills[Symbol.asyncDispose]()
      await lifecycle.stopIdleTimers()
      await destroyWorkerSandboxes(sandboxProvider, sharedSandboxKeys, logger)
    }
  }
}
