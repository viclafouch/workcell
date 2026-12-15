import { z } from 'zod'
import type { ChatMiddleware, ToolCall } from '@tanstack/ai'
import { createExtensionPoint, definePlugin } from '@tanstack/ai-harness'
import { reviewFirstRefusal } from '#/prompts/worker.ts'

const REQUIRED_REVIEW = 'workcell/required-review'

const LOAD_SKILL = 'load_skill'

export const PullRequestOpeners = createExtensionPoint<string>(
  'workcell/pull-request-openers'
)

const loadSkillInputSchema = z.object({ name: z.string() })

function loadedSkillOf({ function: { arguments: text } }: ToolCall) {
  try {
    return loadSkillInputSchema.parse(JSON.parse(text)).name
  } catch {
    return null
  }
}

export function requiredReview(skill: string) {
  return definePlugin({
    name: REQUIRED_REVIEW,
    setup: (setupContext) => {
      const review = setupContext.state({ isLoaded: false })

      const gate: ChatMiddleware = {
        name: REQUIRED_REVIEW,
        onAfterToolCall: async (_ctx, { toolName, toolCall, ok }) => {
          if (
            ok &&
            toolName === LOAD_SKILL &&
            loadedSkillOf(toolCall) === skill
          ) {
            await review.update(() => {
              return { isLoaded: true }
            })
          }
        },
        onGuardToolCall: async (_ctx, { toolName }) => {
          if (!setupContext.collect(PullRequestOpeners).includes(toolName)) {
            return
          }

          const { isLoaded } = await review.get()

          return isLoaded
            ? undefined
            : { type: 'skip', result: { error: reviewFirstRefusal(skill) } }
        }
      }

      return { middleware: [gate], agentMiddleware: [gate] }
    }
  })
}
