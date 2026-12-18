import { z } from 'zod'
import type {
  AnyHarness,
  HarnessHost,
  SessionIndexEntry
} from '@tanstack/ai-harness'
import {
  feedbackReportsOf,
  toolFailureCountsOf,
  type FeedbackReport
} from '#/feedback/feedback-report.ts'
import { HOST_USER } from '#/host/access.ts'
import { workerMetadataSchema, type TaskOutcome } from '#/session/metadata.ts'
import type { SkillVersions } from '#/skills/skill-versions.ts'

const SEQUENCE_LENGTH = 3

const KEPT_SEQUENCES = 10

const HEAVY_TASK_FACTOR = 2

type TaskSignals = {
  threadId: string
  name?: string
  task?: string
  outcome?: TaskOutcome
  interventions: number
  tokens: number
  toolCalls: readonly string[]
  failureCounts: Readonly<Record<string, Readonly<Record<string, number>>>>
  feedback: readonly FeedbackReport[]
}

type ReadWeekSignalsParams = {
  host: HarnessHost
  harnesses: readonly AnyHarness[]
  skillVersions: SkillVersions
  since: Temporal.Instant
}

function toolCallsOf(messages: readonly { toolCalls?: unknown }[]) {
  return messages.flatMap(({ toolCalls }) => {
    return Array.isArray(toolCalls)
      ? toolCalls.flatMap((call: { function?: { name?: unknown } }) => {
          const name = call.function?.name

          return typeof name === 'string' ? [name] : []
        })
      : []
  })
}

type SignalsOfThreadParams = {
  host: HarnessHost
  harness: AnyHarness
  entry: SessionIndexEntry
}

async function signalsOfThread({
  host,
  harness,
  entry: { threadId, metadata, usage }
}: SignalsOfThreadParams): Promise<TaskSignals> {
  const view = await host.observe(harness, { user: HOST_USER, threadId })
  const [{ plugins }, transcript] = await Promise.all([
    view.snapshot(),
    view.transcript()
  ])
  const worker = workerMetadataSchema.partial().safeParse(metadata).data

  return {
    threadId,
    name: worker?.name,
    task: worker?.task,
    outcome: worker?.outcome,
    interventions: worker?.interventions?.length ?? 0,
    tokens: usage?.totalTokens ?? 0,
    toolCalls: toolCallsOf(transcript),
    failureCounts: toolFailureCountsOf(plugins),
    feedback: feedbackReportsOf(plugins)
  }
}

function sequencesOf(toolCalls: readonly string[]) {
  return new Set(
    toolCalls.slice(0, 1 - SEQUENCE_LENGTH || undefined).map((_, index) => {
      return JSON.stringify(toolCalls.slice(index, index + SEQUENCE_LENGTH))
    })
  )
}

function repeatedSequencesOf(tasks: readonly TaskSignals[]) {
  const tasksBySequence = new Map<string, number>()

  for (const { toolCalls } of tasks) {
    for (const sequence of sequencesOf(toolCalls)) {
      tasksBySequence.set(sequence, (tasksBySequence.get(sequence) ?? 0) + 1)
    }
  }

  return [...tasksBySequence]
    .filter(([, count]) => {
      return count > 1
    })
    .toSorted(([, first], [, second]) => {
      return second - first
    })
    .slice(0, KEPT_SEQUENCES)
    .map(([sequence, count]) => {
      const tools = z.array(z.string()).parse(JSON.parse(sequence))

      return { tools, tasks: count }
    })
}

function toolFailuresOf(tasks: readonly TaskSignals[]) {
  const counts = new Map<string, number>()

  for (const { failureCounts } of tasks) {
    for (const [tool, byCode] of Object.entries(failureCounts)) {
      for (const [code, count] of Object.entries(byCode)) {
        const key = JSON.stringify([tool, code])
        counts.set(key, (counts.get(key) ?? 0) + count)
      }
    }
  }

  return [...counts]
    .map(([key, count]) => {
      const [tool = '', code = ''] = z.array(z.string()).parse(JSON.parse(key))

      return { tool, code, count }
    })
    .toSorted((first, second) => {
      return second.count - first.count || first.tool.localeCompare(second.tool)
    })
}

function medianOf(values: readonly number[]) {
  const sorted = values.toSorted((first, second) => {
    return first - second
  })

  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function heavyTasksOf(tasks: readonly TaskSignals[]) {
  const medianCalls = medianOf(
    tasks.map(({ toolCalls }) => {
      return toolCalls.length
    })
  )
  const medianTokens = medianOf(
    tasks.map(({ tokens }) => {
      return tokens
    })
  )

  return tasks.flatMap(
    ({ threadId, name, task, toolCalls, tokens, outcome }) => {
      return toolCalls.length > medianCalls * HEAVY_TASK_FACTOR ||
        tokens > medianTokens * HEAVY_TASK_FACTOR
        ? [
            {
              threadId,
              name,
              task,
              toolCalls: toolCalls.length,
              tokens,
              costUsd: outcome?.costUsd
            }
          ]
        : []
    }
  )
}

function feedbackGroupsOf(tasks: readonly TaskSignals[]) {
  const groups = Map.groupBy(
    tasks.flatMap(({ feedback }) => {
      return feedback
    }),
    ({ fingerprint }) => {
      return fingerprint
    }
  )

  return [...groups.values()].map((reports) => {
    const [first] = reports

    return {
      fingerprint: first?.fingerprint,
      kind: first?.kind,
      tool: first?.tool,
      skill: first?.skill,
      failureCode: first?.failureCode,
      reports: reports
        .toSorted((earlier, later) => {
          return earlier.at.localeCompare(later.at)
        })
        .map(({ threadId, impact, observed, expected, source, at }) => {
          return { threadId, impact, observed, expected, source, at }
        })
    }
  })
}

function countsOf(values: readonly string[]) {
  return Object.fromEntries(
    Map.groupBy(values, (value) => {
      return value
    })
      .entries()
      .map(([value, all]) => {
        return [value, all.length]
      })
  )
}

export async function readWeekSignals({
  host,
  harnesses,
  skillVersions,
  since
}: ReadWeekSignalsParams) {
  const perHarness = await Promise.all(
    harnesses.map(async (harness) => {
      const { entries } = await host.sessions.list({
        user: HOST_USER,
        harness: harness.name,
        withArchived: true
      })

      return Promise.all(
        entries
          .filter(({ updatedAt }) => {
            return updatedAt >= since.epochMilliseconds
          })
          .map(async (entry) => {
            return signalsOfThread({ host, harness, entry })
          })
      )
    })
  )
  const tasks = perHarness.flat()

  return {
    tasks: tasks.length,
    costUsd: tasks.reduce((sum, { outcome }) => {
      return sum + (outcome?.costUsd ?? 0)
    }, 0),
    outcomes: countsOf(
      tasks.flatMap(({ outcome }) => {
        return outcome?.value ?? []
      })
    ),
    interventions: tasks.reduce((sum, { interventions }) => {
      return sum + interventions
    }, 0),
    toolFailures: toolFailuresOf(tasks),
    repeatedSequences: repeatedSequencesOf(tasks),
    heavyTasks: heavyTasksOf(tasks),
    feedbackGroups: feedbackGroupsOf(tasks),
    skillChanges: await skillVersions.changedSince(since)
  }
}

export type WeekSignals = Awaited<ReturnType<typeof readWeekSignals>>
