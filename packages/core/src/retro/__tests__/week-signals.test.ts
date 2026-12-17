import { beforeAll, describe, expect, it } from 'vitest'
import { createHarnessHost } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText, type FakeResponseStep } from '@tanstack/ai/testing'
import { readWeekSignals } from '#/retro/week-signals.ts'
import { skillVersions } from '#/skills/skill-versions.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'
import { defineTestWorker } from '#/testing/tool-call.ts'

const ALL_THREE_TASKS = 3

const EVERY_SESSION = Temporal.Instant.from('2000-01-01T00:00:00Z')

const READ_MISSING_FILE: FakeResponseStep = {
  toolCalls: [{ name: 'read_file', input: { path: 'no-such-file.ts' } }]
}

const PUSH_TO_MAIN: FakeResponseStep = {
  toolCalls: [{ name: 'bash', input: { command: 'git push origin main' } }]
}

const LIST_FILES: FakeResponseStep = {
  toolCalls: [{ name: 'bash', input: { command: 'ls' } }]
}

const PUSH_REPORT: FakeResponseStep = {
  toolCalls: [
    {
      name: 'submit_feedback',
      input: {
        kind: 'confusing',
        observed: 'git push origin main was refused with no reason.',
        expected: 'The refusal names the branch I can push to.',
        tool: 'bash',
        source: 'agent'
      }
    }
  ]
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

function threadIdsOf(reports: readonly { threadId: string }[] = []) {
  return reports
    .map(({ threadId }) => {
      return threadId
    })
    .toSorted()
}

async function runTasks(tasks: readonly FakeResponseStep[][]) {
  const persistence = memoryPersistence()
  const host = createHarnessHost({ persistence, logger: SILENT_HOST_LOGGER })
  const workers = await Promise.all(
    tasks.map(async (steps, index) => {
      const model = fakeText()
      model.setResponses([...steps, { text: 'Done.' }])
      const worker = defineTestWorker({ host, model, hostFree })
      await using session = await host.open(worker, {
        threadId: `task-${index}`,
        user: TEST_STARTER
      })
      await session.setPluginSetting({ key: 'mode', value: 'bypass' })
      await session.updateIndexEntry({
        metadata: {
          name: `Worker ${index}`,
          task: `Task ${index}`,
          repository: 'acme/app'
        }
      })
      await session.send('Work on the task.')

      return worker
    })
  )

  return { host, harnesses: workers.slice(0, 1) }
}

describe('the signals of the week', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox({})

    return async () => {
      await hostFree.destroy()
    }
  })

  it('counts the failures of each tool by code, and the tool sequences that repeat across tasks', async () => {
    const sameSequence = [READ_MISSING_FILE, PUSH_TO_MAIN, LIST_FILES]
    const { host, harnesses } = await runTasks([
      sameSequence,
      sameSequence,
      [LIST_FILES]
    ])

    const signals = await readWeekSignals({
      host,
      harnesses,
      skillVersions: skillVersions(memoryPersistence().stores.metadata),
      since: EVERY_SESSION
    })

    expect(signals.tasks).toBe(ALL_THREE_TASKS)
    expect(signals.toolFailures).toStrictEqual([
      { tool: 'bash', code: 'denied_by_rule', count: 2 },
      { tool: 'read_file', code: 'uncoded', count: 2 }
    ])
    expect(signals.repeatedSequences).toStrictEqual([
      { tools: ['read_file', 'bash', 'bash'], tasks: 2 }
    ])
  })

  it('names the tasks that took far more tool calls than their peers', async () => {
    const { host, harnesses } = await runTasks([
      [LIST_FILES],
      [LIST_FILES],
      [LIST_FILES, LIST_FILES, LIST_FILES, LIST_FILES, LIST_FILES, LIST_FILES]
    ])

    const signals = await readWeekSignals({
      host,
      harnesses,
      skillVersions: skillVersions(memoryPersistence().stores.metadata),
      since: EVERY_SESSION
    })

    expect(signals.heavyTasks).toStrictEqual([
      expect.objectContaining({ threadId: 'task-2', toolCalls: 6 })
    ])
  })

  it('groups the reports of the week by fingerprint, for the triage', async () => {
    const { host, harnesses } = await runTasks([
      [PUSH_TO_MAIN, PUSH_REPORT],
      [PUSH_TO_MAIN, PUSH_REPORT]
    ])

    const signals = await readWeekSignals({
      host,
      harnesses,
      skillVersions: skillVersions(memoryPersistence().stores.metadata),
      since: EVERY_SESSION
    })

    const [group] = signals.feedbackGroups
    const reports = group?.reports

    expect(signals.feedbackGroups).toHaveLength(1)
    expect(group).toMatchObject({
      kind: 'confusing',
      tool: 'bash',
      failureCode: 'denied_by_rule'
    })
    expect(threadIdsOf(reports)).toStrictEqual(['task-0', 'task-1'])
  })
})
