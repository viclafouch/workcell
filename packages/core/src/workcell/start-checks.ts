import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  resolveAllSecrets,
  type SandboxDefinition,
  type Secrets
} from '@tanstack/ai-sandbox'
import type { Database } from '@workcell/postgres'
import { StartRefusalError } from '#/host/start-refusal.ts'
import type { LeveledLog } from '#/host/tanstack-logger.ts'
import { waitUntilReady } from '#/host/wait-until-ready.ts'
import { mcpServers } from '#/mcp/mcp-servers.ts'
import type { McpSkillServer } from '#/skills/mcp-skill-source.ts'
import type { OpenWorkcellParams, OrchestratorOptions } from './options.ts'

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

export async function requireCurrentSchema(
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
  'sandboxes' | 'workers' | 'orchestrator' | 'secrets'
>

export function checkStartConfig({
  sandboxes,
  workers,
  orchestrator,
  secrets
}: CheckStartConfigParams) {
  requireOneSandboxPackage([
    ...Object.values(sandboxes.repositories).map(({ sandbox }) => {
      return sandbox
    }),
    ...(orchestrator === undefined ? [] : [orchestrator.library.sandbox])
  ])
  const skillServers = [
    ...(workers.skills.servers ?? []),
    ...(orchestrator?.skills?.servers ?? [])
  ]
  requireOneServerPerPrefix(skillServers)
  const workerHands = workers.mcpServers ?? {}
  const orchestratorHands = orchestrator?.mcpServers ?? {}

  return {
    skillsConfig: {
      projectServers: skillServers,
      workerHands,
      orchestratorHands,
      secrets
    },
    workerMcp: mcpServers({
      servers: workerHands,
      secrets,
      unruledWrite: 'deny'
    }),
    orchestratorMcp: mcpServers({
      servers: orchestratorHands,
      secrets,
      unruledWrite: 'ask'
    })
  }
}

export function requireModelPrices(
  models: OpenWorkcellParams['models'],
  orchestratorOptions: OrchestratorOptions | undefined
) {
  const { pricing } = models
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
