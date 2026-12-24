import type { AnyTextAdapter } from '@tanstack/ai'
import type { HarnessHost, HarnessPlugin } from '@tanstack/ai-harness'
import { title } from '@tanstack/ai-harness/plugins'
import { defineOrchestratorHarness } from '#/orchestrator/orchestrator-harness.ts'
import { createOrchestrator } from '#/orchestrator/orchestrator.ts'
import type { createLibrarySandbox } from '#/sandbox/library-sandbox.ts'
import type { WorkcellSkills } from '#/skills/workcell-skills.ts'
import type { AgentFiles } from './agent-files.ts'
import type { OrchestratorOptions, WorkcellLogger } from './options.ts'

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
  files: AgentFiles
  mcpPlugins: readonly HarnessPlugin[]
  logger: WorkcellLogger
}

export function openOrchestrator({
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
  files,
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
      ...files.sendFilesFrom(async (_threadId, path) => {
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

  return createOrchestrator({
    host,
    harness,
    readMessage: files.messageReaderOf(model),
    logger
  })
}
