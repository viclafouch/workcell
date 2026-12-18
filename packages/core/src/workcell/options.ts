import type { AnyTextAdapter, ReasoningOption } from '@tanstack/ai'
import type { HarnessPlugin, PermissionMode } from '@tanstack/ai-harness'
import type { SandboxDefinition } from '@tanstack/ai-sandbox'
import type { Database, SentFileStore } from '@workcell/postgres'
import type { BudgetLimits } from '#/budget/limits.ts'
import type { ModelPricing } from '#/budget/spending.ts'
import type { FeedbackOptions } from '#/feedback/feedback-report.ts'
import type { AcceptAllowedSendersParams } from '#/host/allowed-senders.ts'
import type { LeveledLog } from '#/host/tanstack-logger.ts'
import type { MessageFileOptions } from '#/inputs/message-files.ts'
import type { McpServerOptions } from '#/mcp-server/mcp-server.ts'
import type { McpServers } from '#/mcp/mcp-servers.ts'
import type { LibraryRepositories } from '#/sandbox/library-sandbox.ts'
import type { Schedule } from '#/schedules/schedules.ts'
import type { McpSkillServer } from '#/skills/mcp-skill-source.ts'
import type { WorkerObservability } from '#/telemetry/worker-telemetry.ts'
import type { WorkerIdentityEnvParams } from '#/workers/identity.ts'
import type {
  ListedSandboxProvider,
  RepositorySandboxes
} from '#/workers/sandbox/repository-sandboxes.ts'
import type { OnWorkerStart } from '#/workers/start/worker-task.ts'

export type WorkcellLogger = {
  child: (bindings: Record<string, unknown>) => LeveledLog
}

type SkillOptions = {
  dirs: readonly string[]
  servers?: readonly McpSkillServer[]
}

type AgentOptions = {
  limits: BudgetLimits
  plugins: readonly HarnessPlugin[]
  mcpServers?: McpServers
}

export type OrchestratorOptions = AgentOptions & {
  name: string
  model: AnyTextAdapter
  library: {
    sandbox: SandboxDefinition
    repositories: LibraryRepositories
    mapFolders?: readonly string[]
    pullIntervalMs: number
  }
  reasoning?: ReasoningOption
  skills?: SkillOptions
  title?: HarnessPlugin | null
  scope?: string
}

type WorkerOptions = AgentOptions & {
  names: readonly string[]
  gitIdentity: WorkerIdentityEnvParams
  capacity: number
  maxRunningTurns: number
  skills: SkillOptions & { review?: string }
  permissionMode?: PermissionMode
  finishedTaskDays?: number
  onStart?: OnWorkerStart
}

export type OpenWorkcellParams = {
  logger: WorkcellLogger
  secrets: Readonly<Record<string, string>>
  senders: AcceptAllowedSendersParams
  store: { database: Database; migrateCommand: string }
  models: {
    worker: AnyTextAdapter
    compaction: AnyTextAdapter
    pricing: ModelPricing
    title?: AnyTextAdapter
    subagent?: AnyTextAdapter
    reasoning?: ReasoningOption
  }
  sandboxes: {
    provider: ListedSandboxProvider
    repositories: RepositorySandboxes
    idleMs?: number
  }
  workers: WorkerOptions
  orchestrator?: OrchestratorOptions
  files?: { read?: MessageFileOptions; sent?: SentFileStore }
  schedules?: readonly Schedule[]
  feedback?: FeedbackOptions
  mcp?: McpServerOptions
  observability?: WorkerObservability
}
