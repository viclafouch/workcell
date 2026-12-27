import { createSandboxInstanceStore } from '@workcell/postgres'
import { openWorkcellFeedback } from '#/feedback/workcell-feedback.ts'
import { isStarterIn } from '#/host/allowed-senders.ts'
import { waitUntilReady } from '#/host/wait-until-ready.ts'
import { mcpServerOpener } from '#/mcp-server/mcp-server.ts'
import { createWaysIn } from '#/orchestrator/ways-in.ts'
import { createLibrarySandbox } from '#/sandbox/library-sandbox.ts'
import { openScheduledWork } from '#/schedules/scheduled-work.ts'
import { openWorkcellSkills } from '#/skills/workcell-skills.ts'
import { workcellTracer } from '#/telemetry/worker-telemetry.ts'
import { destroyWorkerSandboxes } from '#/workers/sandbox/stop-sandboxes.ts'
import { createWorkerActivity } from '#/workers/view/worker-activity.ts'
import { agentFiles } from './agent-files.ts'
import { createWorkcellHost } from './create-host.ts'
import { openOrchestrator } from './open-orchestrator.ts'
import { openWorkers } from './open-workers.ts'
import type { OpenWorkcellParams } from './options.ts'
import {
  checkStartConfig,
  requireCurrentSchema,
  requireModelPrices
} from './start-checks.ts'

export async function openWorkcell({
  logger,
  secrets,
  senders,
  store: { database, migrateCommand },
  models,
  sandboxes,
  workers: workerOptions,
  orchestrator: orchestratorOptions,
  files: fileOptions,
  schedules = [],
  feedback,
  mcp,
  observability
}: OpenWorkcellParams) {
  const { skillsConfig, workerMcp, orchestratorMcp } = checkStartConfig({
    sandboxes,
    workers: workerOptions,
    orchestrator: orchestratorOptions,
    secrets
  })
  const { provider } = sandboxes
  const repositories = Object.keys(sandboxes.repositories)
  const workcellFeedback = openWorkcellFeedback({ feedback, repositories })
  const startLog = logger.child({ module: 'host' })
  await requireCurrentSchema(database, migrateCommand, startLog)
  const { subagentModel, titleModel } = requireModelPrices(
    models,
    orchestratorOptions
  )

  const isStarter = isStarterIn(senders.starterIds)
  const secretValues = Object.values(secrets)
  const files = agentFiles({ files: fileOptions, secretValues, logger })
  const activity = createWorkerActivity({
    pricing: models.pricing,
    secretValues
  })
  const tracer = workcellTracer(observability)
  const { host, metadata, personOf } = createWorkcellHost({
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
  const instances = createSandboxInstanceStore(database)
  const library =
    orchestratorOptions === undefined
      ? undefined
      : createLibrarySandbox({
          ...orchestratorOptions.library,
          listSandboxes: provider.list,
          instances,
          logger
        })
  const sharedSandboxKeys = library === undefined ? [] : [library.key]
  const scheduledWork = openScheduledWork({
    host,
    adapter: subagentModel,
    schedules,
    isStarter,
    repositories,
    workcellSkills,
    logger: logger.child({ module: 'schedules' })
  })
  const {
    harness,
    workers,
    workerView,
    board,
    viewWorkers,
    finishedTaskDays,
    prebuilds,
    stopIdleTimers
  } = openWorkers({
    options: workerOptions,
    sandboxes,
    models,
    database,
    host,
    isStarter,
    secretValues,
    subagentModel,
    sharedSandboxKeys,
    instances,
    files,
    skillSourcesOf: workcellSkills.worker,
    scheduledWork,
    mcpPlugins: workerMcp,
    feedback: workcellFeedback.options,
    activity,
    tracer,
    observability,
    logger
  })
  const waysIn = createWaysIn()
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
            pricing: models.pricing,
            feedback: workcellFeedback.options,
            observability
          },
          host,
          skillSourcesOf: workcellSkills.orchestrator,
          compactionAdapter: models.compaction,
          titleModel,
          files,
          mcpPlugins: orchestratorMcp,
          logger
        })
  await waitUntilReady('sandbox provider', provider.list, startLog)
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
      personOf,
      isStarter,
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
      await stopIdleTimers()
      await destroyWorkerSandboxes(provider, sharedSandboxKeys, logger)
    }
  }
}
