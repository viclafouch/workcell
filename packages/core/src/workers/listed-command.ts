import { HARNESS_EVENTS, type HarnessSession } from '@tanstack/ai-harness'
import type { ServesSkill } from '#/skills/served-skills.ts'

const COMMAND_WAIT_MS = 60_000

class UnservedSkillError extends Error {
  constructor(name: string) {
    super(
      `No skill named ${name}: no skill folder or skill server of the project serves it.`
    )
    this.name = 'UnservedSkillError'
  }
}

type ListingSession = Pick<HarnessSession, 'commands' | 'onEvent'>

export async function whenCommandListed(
  session: ListingSession,
  name: string,
  servesSkill: ServesSkill
) {
  if (!(await servesSkill(name))) {
    throw new UnservedSkillError(name)
  }

  const isListed = () => {
    return session.commands().some((command) => {
      return command.name === name
    })
  }
  const listed = Promise.withResolvers<null>()
  const stopListening = session.onEvent('CUSTOM', ({ event }) => {
    if (event.name === HARNESS_EVENTS.commandsChanged && isListed()) {
      listed.resolve(null)
    }
  })
  const timeout = AbortSignal.timeout(COMMAND_WAIT_MS)
  const onTimeout = () => {
    listed.reject(timeout.reason)
  }
  timeout.addEventListener('abort', onTimeout, { once: true })

  if (isListed()) {
    listed.resolve(null)
  }

  try {
    await listed.promise
  } finally {
    timeout.removeEventListener('abort', onTimeout)
    stopListening()
  }
}
