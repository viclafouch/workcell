import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { LogLine } from '#/host/mcp-server-log.ts'
import { handSkillServers } from '#/skills/hand-skills.ts'
import { mcpSkillSource } from '#/skills/mcp-skill-source.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { runWorkerToolCall } from '#/testing/tool-call.ts'
import { REVIEW_BODY, serveSkillsOnHttp } from './skill-server.ts'

const HAND_TOKEN = 'hand-token-of-the-host'

const TOKEN_NAME = 'TRACKER_TOKEN'

const LOAD_REVIEW = { name: 'load_skill', input: { name: 'tracker:review' } }

function silentLog() {
  return {
    debug: vi.fn<LogLine>(),
    info: vi.fn<LogLine>(),
    warn: vi.fn<LogLine>(),
    error: vi.fn<LogLine>()
  }
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

describe('the skills of a hand', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()

    return async () => {
      await hostFree.destroy()
    }
  })

  it('reach the worker when the hand turns them on, through the token the host holds', async () => {
    await using server = await serveSkillsOnHttp({ token: HAND_TOKEN })
    await using stack = new AsyncDisposableStack()
    const skillSources = handSkillServers({
      servers: {
        tracker: { url: server.url.href, secretName: TOKEN_NAME, skills: true }
      },
      secrets: { [TOKEN_NAME]: HAND_TOKEN }
    }).map((hand) => {
      return stack.use(mcpSkillSource({ ...hand, log: silentLog() }))
    })

    const run = await runWorkerToolCall({
      hostFree,
      toolCall: LOAD_REVIEW,
      skillSources
    })

    expect(run.systemPrompt).toContain('tracker:review')
    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'tracker:review',
      content: REVIEW_BODY.trimEnd()
    })
    expect(JSON.stringify(run)).not.toContain(HAND_TOKEN)
  })

  it('stay off for a hand that does not turn them on', () => {
    const hands = handSkillServers({
      servers: { tracker: { url: 'https://tracker.test/mcp' } },
      secrets: {}
    })

    expect(hands).toStrictEqual([])
  })
})
