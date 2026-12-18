import type { Tracer } from '@opentelemetry/api'
import type { AnyTextAdapter } from '@tanstack/ai'
import type { HarnessHost, HarnessPlugin } from '@tanstack/ai-harness'
import type { SandboxInstanceStore } from '@tanstack/ai-sandbox'
import { createWorkerChangesStore } from '@workcell/postgres'
import type { FeedbackOptions } from '#/feedback/feedback-report.ts'
import { HOST_USER } from '#/host/access.ts'
import type { IsStarter } from '#/host/allowed-senders.ts'
import type { openScheduledWork } from '#/schedules/scheduled-work.ts'
import { workerMetadataSchema } from '#/session/metadata.ts'
import { servedSkills } from '#/skills/served-skills.ts'
import type { WorkcellSkills } from '#/skills/workcell-skills.ts'
import { defineWorkerHarness } from '#/workers/harness.ts'
import { createPrebuilds } from '#/workers/sandbox/prebuilds.ts'
import type { RepositorySandboxes } from '#/workers/sandbox/repository-sandboxes.ts'
import { createWorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'
import { createWorkerLifecycle } from '#/workers/turn/lifecycle.ts'
import type { createWorkerActivity } from '#/workers/view/worker-activity.ts'
import {
  boardReader,
  openWorkerBoard,
  type WorkerSources
} from '#/workers/view/worker-board.ts'
import { createWorkerView } from '#/workers/view/worker-view-reader.ts'
import { createWorkers } from '#/workers/workers.ts'
import type { AgentFiles } from './agent-files.ts'
import type { OpenWorkcellParams } from './options.ts'

const FINISHED_TASK_DAYS = 7

type OpenWorkersParams = Pick<
  OpenWorkcellParams,
  'logger' | 'models' | 'observability' | 'sandboxes'
> & {
  options: OpenWorkcellParams['workers']
  database: OpenWorkcellParams['store']['database']
  host: HarnessHost
  isStarter: IsStarter
  secretValues: readonly string[]
  subagentModel: AnyTextAdapter
  sharedSandboxKeys: readonly string[]
  instances: SandboxInstanceStore
  files: AgentFiles
  skillSourcesOf: WorkcellSkills['worker']
  scheduledWork: ReturnType<typeof openScheduledWork>
  mcpPlugins: readonly HarnessPlugin[]
  feedback: FeedbackOptions
  activity: ReturnType<typeof createWorkerActivity>
  tracer: Tracer
}

function prebuildsOf(repositories: RepositorySandboxes) {
  return Object.fromEntries(
    Object.entries(repositories).flatMap(([repository, { prebuild }]) => {
      return prebuild === undefined ? [] : [[repository, prebuild]]
    })
  )
}

function repositoryReader(host: HarnessHost) {
  return async (threadId: string) => {
    const entry = await host.sessions.get({ user: HOST_USER, threadId })

    return workerMetadataSchema.parse(entry?.metadata).repository
  }
}

export function openWorkers({
  options: {
    names,
    gitIdentity,
    capacity,
    maxRunningTurns,
    limits,
    skills,
    plugins,
    permissionMode = 'acceptEdits',
    finishedTaskDays = FINISHED_TASK_DAYS,
    onStart
  },
  sandboxes: { provider, repositories, idleMs },
  models,
  database,
  host,
  isStarter,
  secretValues,
  subagentModel,
  sharedSandboxKeys,
  instances,
  files,
  skillSourcesOf,
  scheduledWork,
  mcpPlugins,
  feedback,
  activity,
  tracer,
  observability,
  logger
}: OpenWorkersParams) {
  const { pricing } = models
  const repositoryOf = repositoryReader(host)
  const prebuilds = createPrebuilds({
    prebuilds: prebuildsOf(repositories),
    logger
  })
  const workerSandbox = createWorkerSandbox({
    sandboxes: repositories,
    prebuildReady: async (threadId, signal) => {
      await prebuilds.ready(await repositoryOf(threadId), signal)
    },
    repositoryOf,
    listSandboxes: provider.list,
    instances,
    changes: createWorkerChangesStore(database),
    gitIdentity,
    logger
  })
  const lifecycle = createWorkerLifecycle({
    host,
    sandboxes: repositories,
    sandboxProvider: provider,
    sharedSandboxKeys,
    workerSandbox,
    logger,
    secretValues,
    maxRunningTurns,
    budget: { pricing, defaultLimits: limits },
    tracer,
    idleSandboxMs: idleMs
  })
  const workerSkills = scheduledWork.withRetroSkill({
    ...skills,
    sources: skillSourcesOf(skills.servers)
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
    defaultLimits: limits,
    plugins: [
      activity.plugin,
      workerSandbox.plugin,
      workerSandbox.branchPlugin,
      ...files.sendFilesFrom(workerSandbox.readFile),
      ...mcpPlugins,
      scheduledWork.retroPlugin,
      ...plugins
    ],
    feedback,
    observability
  })
  const workers = createWorkers({
    host,
    harness,
    lifecycle,
    isStarter,
    repositories: Object.keys(repositories),
    workerNames: names,
    permissionMode,
    logger,
    readMessage: files.messageReaderOf(models.worker),
    capacity,
    model: String(models.worker.model),
    servesSkill: servedSkills(workerSkills),
    onWorkerStart: onStart
  })
  const sources = {
    host,
    harness,
    finishedTaskDays,
    lifecycle,
    activity,
    workerSandbox
  } satisfies WorkerSources
  const workerView = createWorkerView({
    ...sources,
    readWorkers: workers.readWorkers,
    readFinishedWorkers: workers.readFinishedWorkers,
    pricing,
    defaultLimits: limits,
    secretValues
  })
  const board = openWorkerBoard({ ...sources, workerView, logger })

  return {
    harness,
    workers,
    workerView,
    board,
    viewWorkers: boardReader(board),
    finishedTaskDays,
    prebuilds,
    stopIdleTimers: lifecycle.stopIdleTimers
  }
}
