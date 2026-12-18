import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { defineAgent, toolDefinition, type AnyTextAdapter } from '@tanstack/ai'
import { definePlugin, durableTool } from '@tanstack/ai-harness'
import { RETRO_TEXT } from '#/prompts/retro.ts'
import type { WeekSignals } from '#/retro/week-signals.ts'
import { agentMetadataSchema, type AgentMetadata } from '#/session/metadata.ts'
import type { WorkerTask } from '#/workers/start/worker-task.ts'

export const RETRO_SKILL = 'retro'

export const WORKCELL_SKILLS_DIR = fileURLToPath(
  new URL('../../skills', import.meta.url)
)

const RETRO_PLUGIN = 'workcell/retro'

const READ_WEEK_SIGNALS = 'read_week_signals'

const TRIAGE_FEEDBACK = 'triage_feedback'

const PROPOSE_LESSONS = 'propose_lessons'

const RETRO_TOOLS = new Set<unknown>([
  READ_WEEK_SIGNALS,
  TRIAGE_FEEDBACK,
  PROPOSE_LESSONS
])

const WEEK = { hours: 168 }

const SKILL_PREFIX = /^(?<prefix>[^:]+):/u

type RetroParams = {
  readWeekSignals: (since: Temporal.Instant) => Promise<WeekSignals>
  repositories: readonly string[]
  skillRepositories: Readonly<Record<string, string>>
  startWorker: (task: WorkerTask) => Promise<{ name: string }>
  triageAdapter: AnyTextAdapter
}

const retroStateSchema = z.object({
  proposedRepositories: z.array(z.string())
})

type RetroState = z.infer<typeof retroStateSchema>

const runContextSchema = z.object({
  run: z.object({ user: z.object({ id: z.string() }) })
})

const readWeekSignalsDefinition = toolDefinition({
  name: READ_WEEK_SIGNALS,
  description: RETRO_TEXT.readWeekSignals,
  inputSchema: z.object({})
})

const proposeLessonsDefinition = toolDefinition({
  name: PROPOSE_LESSONS,
  description: RETRO_TEXT.proposeLessons.description,
  inputSchema: z.object({
    repository: z
      .string()
      .optional()
      .describe(RETRO_TEXT.proposeLessons.repository),
    skill: z.string().optional().describe(RETRO_TEXT.proposeLessons.skill),
    lessons: z
      .array(z.string().min(1))
      .min(1)
      .describe(RETRO_TEXT.proposeLessons.lessons)
  })
})

function weekStart() {
  return Temporal.Now.instant().subtract(WEEK)
}

export function retro({
  readWeekSignals,
  repositories,
  skillRepositories,
  startWorker,
  triageAdapter
}: RetroParams) {
  const repositoryOfSkill = (skill: string) => {
    const prefix = SKILL_PREFIX.exec(skill)?.groups?.prefix

    return prefix === undefined ? undefined : skillRepositories[prefix]
  }

  return definePlugin({
    name: RETRO_PLUGIN,
    metadataSchema: agentMetadataSchema,
    setup: (setupContext) => {
      const state = setupContext.state<RetroState>({
        proposedRepositories: []
      })
      let metadata: AgentMetadata | null = null

      const isRetro = () => {
        return metadata?.entrySkill === RETRO_SKILL
      }

      const readSignals = durableTool(
        readWeekSignalsDefinition,
        async () => {
          const { feedbackGroups, ...signals } =
            await readWeekSignals(weekStart())
          await setupContext.session.updateIndexEntry((current) => {
            return current.metadata === undefined
              ? {}
              : {
                  metadata: {
                    ...current.metadata,
                    weekCostUsd: signals.costUsd
                  }
                }
          })

          return { ...signals, reports: feedbackGroups.length }
        },
        { replay: 'safe' }
      )

      const proposeLessons = durableTool(
        proposeLessonsDefinition,
        async ({ repository, skill, lessons }, { context, step }) => {
          const target =
            repository ??
            (skill === undefined ? undefined : repositoryOfSkill(skill))

          if (skill === undefined && repository === undefined) {
            return RETRO_TEXT.noTarget
          }

          if (target === undefined) {
            return RETRO_TEXT.unknownSkill(skill ?? '')
          }

          if (target === metadata?.repository) {
            return RETRO_TEXT.ownRepository
          }

          if (!repositories.includes(target)) {
            return RETRO_TEXT.noSandbox(target)
          }

          const { proposedRepositories } = await state.get()

          if (proposedRepositories.includes(target)) {
            return RETRO_TEXT.alreadyProposed(target)
          }

          const { run } = runContextSchema.parse(context)
          const worker = await step.do('start', async () => {
            const started = await startWorker({
              starter: run.user,
              repository: target,
              task: RETRO_TEXT.workerTask(
                lessons
                  .map((lesson) => {
                    return `- ${lesson}`
                  })
                  .join('\n')
              ),
              inputId: `${metadata?.inputId ?? setupContext.session.threadId}:${target}`
            })

            return started.name
          })
          await state.update((current) => {
            return {
              proposedRepositories: [...current.proposedRepositories, target]
            }
          })

          return RETRO_TEXT.proposed(target, worker)
        },
        { replay: 'never' }
      )

      return {
        onTurnStart: async () => {
          const entry = await setupContext.session.indexEntry()
          metadata = entry?.metadata ?? null
        },
        tools: [readSignals, proposeLessons],
        prepareTools: ({ tools }) => {
          return isRetro()
            ? tools
            : tools.filter(({ name }) => {
                return !RETRO_TOOLS.has(name)
              })
        },
        subagents: [
          defineAgent({
            name: TRIAGE_FEEDBACK,
            description: RETRO_TEXT.triage.description,
            inputSchema: z.object({}),
            run: async (child) => {
              const { feedbackGroups } = await readWeekSignals(weekStart())

              return child.chat({
                adapter: triageAdapter,
                messages: [
                  {
                    role: 'user',
                    content: `${RETRO_TEXT.triage.prompt}\n\n${JSON.stringify(feedbackGroups)}`
                  }
                ],
                tools: []
              })
            }
          })
        ]
      }
    }
  })
}
