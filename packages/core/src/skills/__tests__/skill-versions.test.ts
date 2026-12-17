import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { context, trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider
} from '@opentelemetry/sdk-trace'
import { memoryPersistence } from '@tanstack/ai-persistence'
import type { LogLine } from '#/host/mcp-server-log.ts'
import { mcpSkillSource } from '#/skills/mcp-skill-source.ts'
import { skillVersions } from '#/skills/skill-versions.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { runWorkerToolCall } from '#/testing/tool-call.ts'
import { REVIEW_BODY, skillFiles, startSkillServer } from './skill-server.ts'

const LOAD_REVIEW = { name: 'load_skill', input: { name: 'team:review' } }

const SKILL_CHANGED = 'workcell.skill.changed'

function silentLog() {
  return {
    debug: vi.fn<LogLine>(),
    info: vi.fn<LogLine>(),
    warn: vi.fn<LogLine>(),
    error: vi.fn<LogLine>()
  }
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

let exporter: InMemorySpanExporter

function skillChangesInTrace() {
  return exporter.getFinishedSpans().flatMap(({ events }) => {
    return events.flatMap(({ name, attributes }) => {
      return name === SKILL_CHANGED ? [attributes] : []
    })
  })
}

async function loadReviewFrom(
  server: Awaited<ReturnType<typeof startSkillServer>>,
  versions: ReturnType<typeof skillVersions>
) {
  await using source = mcpSkillSource({
    prefix: 'team',
    server: server.connect,
    log: silentLog(),
    versions
  })

  return await runWorkerToolCall({
    hostFree,
    toolCall: LOAD_REVIEW,
    skillSources: [source]
  })
}

describe('the version of a skill a worker loads', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()

    return async () => {
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    exporter = new InMemorySpanExporter()
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable()
    )
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })]
      })
    )

    return () => {
      trace.disable()
      context.disable()
    }
  })

  it('shows in the trace each file whose digest changed since the last load, across a host restart', async () => {
    const store = memoryPersistence().stores.metadata
    await loadReviewFrom(await startSkillServer(), skillVersions(store))
    const changed = await startSkillServer({
      files: {
        ...skillFiles(),
        'review/STANDARDS.md': '# Standards\n\nShort names win.\n'
      }
    })

    await loadReviewFrom(changed, skillVersions(store))

    expect(skillChangesInTrace()).toStrictEqual([
      {
        'workcell.skill.name': 'team:review',
        'workcell.skill.changed_files': ['STANDARDS.md']
      }
    ])
  })

  it('still gives the worker the skill when the store of the last loads fails', async () => {
    const store = memoryPersistence().stores.metadata
    store.getVersioned = async () => {
      throw new Error('The database is down.')
    }

    const run = await loadReviewFrom(
      await startSkillServer(),
      skillVersions(store)
    )

    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'team:review',
      content: REVIEW_BODY.trimEnd()
    })
    expect(skillChangesInTrace()).toStrictEqual([])
  })

  it('leaves the trace quiet when the skill loads again unchanged', async () => {
    const versions = skillVersions(memoryPersistence().stores.metadata)
    const server = await startSkillServer()

    await loadReviewFrom(server, versions)
    await loadReviewFrom(server, versions)

    expect(skillChangesInTrace()).toStrictEqual([])
  })
})
