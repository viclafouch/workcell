import type { MetadataStore } from '@tanstack/ai'
import type { SkillSource } from '@tanstack/ai-skills'
import type { LeveledLog } from '#/host/tanstack-logger.ts'
import type { McpServers } from '#/mcp/mcp-servers.ts'
import { handSkillServers } from './hand-skills.ts'
import { mcpSkillSources, type McpSkillServer } from './mcp-skill-source.ts'
import { skillVersions } from './skill-versions.ts'

type OpenWorkcellSkillsParams = {
  projectServers: readonly McpSkillServer[]
  workerHands: McpServers
  orchestratorHands: McpServers
  secrets: Readonly<Record<string, string>>
  store: MetadataStore
  log: LeveledLog
}

export function openWorkcellSkills({
  projectServers,
  workerHands,
  orchestratorHands,
  secrets,
  store,
  log
}: OpenWorkcellSkillsParams) {
  const versions = skillVersions(store)
  const project = mcpSkillSources(projectServers, log)
  const withHandsOf = (servers: McpServers) => {
    const hands = handSkillServers({ servers, secrets })
    const sources = mcpSkillSources(hands, log, versions)

    return {
      sourcesOf: (listed?: readonly McpSkillServer[]): SkillSource[] => {
        return [...project.of(listed), ...sources.of(hands)]
      },
      [Symbol.asyncDispose]: sources[Symbol.asyncDispose]
    }
  }
  const worker = withHandsOf(workerHands)
  const orchestrator = withHandsOf(orchestratorHands)

  return {
    projectServers,
    versions,
    worker: worker.sourcesOf,
    orchestrator: orchestrator.sourcesOf,
    [Symbol.asyncDispose]: async () => {
      await Promise.all([
        project[Symbol.asyncDispose](),
        worker[Symbol.asyncDispose](),
        orchestrator[Symbol.asyncDispose]()
      ])
    }
  }
}

export type WorkcellSkills = ReturnType<typeof openWorkcellSkills>
