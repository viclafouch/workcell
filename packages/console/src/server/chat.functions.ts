import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { chatAdapterOf } from '#/lib/chat-input.ts'
import type {
  ChatPerson,
  ChatThreadDetails,
  ConsoleContext
} from './console-context.ts'

const threadInputSchema = z.object({ threadId: z.string().min(1) })

const personInputSchema = threadInputSchema.extend({
  userId: z.string().min(1)
})

const chatOfThread = ({ chats }: ConsoleContext, threadId: string) => {
  const adapter = chatAdapterOf(threadId)

  return chats?.find((candidate) => {
    return candidate.adapter === adapter
  })
}

export const getChatMarks = createServerFn({ method: 'GET' }).handler(
  async ({ context }) => {
    return Promise.all(
      (context.chats ?? []).map(
        async ({ adapter, name, iconUrl, orchestrator }) => {
          const person = await orchestrator?.().catch((error: unknown) => {
            context.logger.error(
              { error, adapter },
              'The chat gave no orchestrator.'
            )

            return null
          })

          return { adapter, name, iconUrl, orchestrator: person ?? null }
        }
      )
    )
  }
)

export const getChatThread = createServerFn({ method: 'GET' })
  .validator(threadInputSchema)
  .handler(async ({ context, data }): Promise<ChatThreadDetails | null> => {
    const chat = chatOfThread(context, data.threadId)

    if (chat?.describe === undefined) {
      return null
    }

    try {
      return await chat.describe(data.threadId)
    } catch (error) {
      context.logger.error(
        { error, threadId: data.threadId },
        'The chat did not describe the thread.'
      )

      return null
    }
  })

export const getChatPerson = createServerFn({ method: 'GET' })
  .validator(personInputSchema)
  .handler(async ({ context, data }): Promise<ChatPerson | null> => {
    const chat = chatOfThread(context, data.threadId)

    try {
      return (await chat?.person?.(data.userId)) ?? null
    } catch (error) {
      context.logger.error(
        { error, threadId: data.threadId },
        'The chat did not name the person.'
      )

      return null
    }
  })
