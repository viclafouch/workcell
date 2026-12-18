import { z } from 'zod'
import type { ChatMiddleware, ToolCall } from '@tanstack/ai'
import { createExtensionPoint, definePlugin } from '@tanstack/ai-harness'
import { reviewFirstRefusal } from '#/prompts/worker.ts'
import { SUBAGENT_TOOL_NAME, subagentInputSchema } from '#/workers/subagent.ts'

const REQUIRED_REVIEW = 'workcell/required-review'

const LOAD_SKILL = 'load_skill'

export const PullRequestOpeners = createExtensionPoint<string>(
  'workcell/pull-request-openers'
)

const loadSkillInputSchema = z.object({ name: z.string() })

function argumentsOf<Schema extends z.ZodType>(
  schema: Schema,
  { function: { arguments: text } }: ToolCall
) {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    return null
  }
}

export function requiredReview(skill: string) {
  return definePlugin({
    name: REQUIRED_REVIEW,
    setup: (setupContext) => {
      const review = setupContext.state({ isLoaded: false, hasRun: false })

      const gate: ChatMiddleware = {
        name: REQUIRED_REVIEW,
        onAfterToolCall: async (_ctx, { toolName, toolCall, ok }) => {
          if (!ok) {
            return
          }

          if (
            toolName === LOAD_SKILL &&
            argumentsOf(loadSkillInputSchema, toolCall)?.name === skill
          ) {
            await review.update((current) => {
              return { ...current, isLoaded: true }
            })
          }

          if (
            toolName === SUBAGENT_TOOL_NAME &&
            argumentsOf(subagentInputSchema, toolCall)?.skill === skill
          ) {
            await review.update((current) => {
              return { ...current, hasRun: current.isLoaded }
            })
          }
        },
        onGuardToolCall: async (_ctx, { toolName }) => {
          if (!setupContext.collect(PullRequestOpeners).includes(toolName)) {
            return
          }

          const { hasRun } = await review.get()

          return hasRun
            ? undefined
            : { type: 'skip', result: { error: reviewFirstRefusal(skill) } }
        }
      }

      return { middleware: [gate], agentMiddleware: [gate] }
    }
  })
}
