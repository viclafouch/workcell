import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { HOST_USER } from '#/host/access.ts'
import {
  REVIEW_BODY,
  STANDARDS,
  startSkillServer
} from '#/skills/__tests__/skill-server.ts'
import {
  callTool,
  routedResponses,
  systemPromptTexts,
  TICKET_START,
  toolResults,
  toolResultsOf
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  askOrchestrator,
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'

const REVIEW_STEP = 'Read `STANDARDS.md`'

const TEAM_SKILL = `---
name: write-release-notes
description: Write the release notes of the team.
---
# Write release notes
`

function recordSystemPromptsThen(
  systemPrompts: string[],
  next: ReturnType<typeof callTool>
): FakeResponseStep {
  return ({ request }) => {
    systemPrompts.push(...systemPromptTexts(request.systemPrompts))

    return next
  }
}

describe('the skills of the orchestrator', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('lists the skills of its skill folders, and loads one', async () => {
    const systemPrompts: string[] = []
    const skillDir = await mkdtemp(join(tmpdir(), 'orchestrator-skills-'))
    await mkdir(join(skillDir, 'write-release-notes'))
    await writeFile(
      join(skillDir, 'write-release-notes', 'SKILL.md'),
      TEAM_SKILL
    )
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      routedResponses([
        recordSystemPromptsThen(
          systemPrompts,
          callTool('load_skill', { name: 'write-release-notes' })
        ),
        { text: 'Loaded.' }
      ]),
      { orchestratorSkillDirs: [skillDir] }
    )

    const answer = await askOrchestrator(agent, { message: 'Write the notes.' })
    await rm(skillDir, { recursive: true, force: true })

    expect(systemPrompts.join('\n')).toContain('write-release-notes')
    expect(toolResultsOf(answer.events).join('\n')).toContain(
      '# Write release notes'
    )
  })

  it('lists the skills of an MCP server under their prefix, and loads one with its files', async () => {
    const systemPrompts: string[] = []
    const server = await startSkillServer()
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      routedResponses([
        recordSystemPromptsThen(
          systemPrompts,
          callTool('load_skill', { name: 'team:review' })
        ),
        callTool('read_skill_resource', {
          skill: 'team:review',
          path: 'STANDARDS.md'
        }),
        { text: 'Reviewed.' }
      ]),
      { orchestratorSkillServers: [{ prefix: 'team', server: server.connect }] }
    )

    const answer = await askOrchestrator(agent, { message: 'Review it.' })

    expect(systemPrompts.join('\n')).toContain('team:review')
    expect(systemPrompts.join('\n')).toContain(
      'Review a diff in two fresh contexts. Use when a person asks for a review.'
    )
    expect(toolResultsOf(answer.events).join('\n')).toContain(
      JSON.stringify(REVIEW_BODY.trimEnd())
    )
    expect(toolResultsOf(answer.events).join('\n')).toContain(
      JSON.stringify(STANDARDS)
    )
  })

  it('shares its connection to an MCP server with the workers that list the same prefix', async () => {
    const server = await startSkillServer()
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      routedResponses(
        [callTool('load_skill', { name: 'team:review' }), { text: 'Loaded.' }],
        [callTool('load_skill', { name: 'team:review' }), { text: 'Loaded.' }]
      ),
      {
        skillServers: [{ prefix: 'team', server: server.connect }],
        orchestratorSkillServers: [{ prefix: 'team', server: server.connect }]
      }
    )

    const answer = await askOrchestrator(agent, { message: 'Review it.' })
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn
    const view = await agent.host.observe(agent.harness, {
      user: HOST_USER,
      threadId: worker.threadId
    })

    expect(toolResultsOf(answer.events).join('\n')).toContain(REVIEW_STEP)
    expect(toolResults(await view.transcript())).toContain(REVIEW_STEP)
    expect(server.connectionCount()).toBe(1)
  })
})
