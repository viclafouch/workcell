import type { AcceptInput, HarnessUser } from '@tanstack/ai-harness'
import { EVENT_THREAD, TAKE_COMMAND } from '#/events/event-intake.ts'

const SENDER_REFUSAL = 'sender_not_allowed'

export type AcceptAllowedSendersParams = {
  starterIds: readonly string[]
  isColleagueThread?: (threadId: string) => boolean
}

export function isStarterIn(starterIds: readonly string[]) {
  return (user: HarnessUser | undefined): user is HarnessUser => {
    return user !== undefined && starterIds.includes(user.id)
  }
}

export type IsStarter = ReturnType<typeof isStarterIn>

export function acceptAllowedSenders({
  starterIds,
  isColleagueThread
}: AcceptAllowedSendersParams): AcceptInput {
  const isStarter = isStarterIn(starterIds)

  return (input, { user, threadId }) => {
    return isStarter(user) ||
      (threadId === EVENT_THREAD &&
        input.op === 'command' &&
        input.name === TAKE_COMMAND) ||
      isColleagueThread?.(threadId) === true ||
      (user !== undefined && threadId === mcpThreadOf(user))
      ? input
      : { refuse: SENDER_REFUSAL }
  }
}

export function mcpThreadOf(user: HarnessUser) {
  return `mcp/${user.id}`
}

export function refusalOf(starter: HarnessUser) {
  return new Error(`${starter.id} may not start or steer a worker.`)
}
