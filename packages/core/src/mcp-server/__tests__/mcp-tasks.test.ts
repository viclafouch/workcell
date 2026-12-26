import { beforeAll, describe, expect, it } from 'vitest'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import {
  bash,
  finishTask,
  REPOSITORY,
  SPENT_AFTER_ONE_CALL
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'
import {
  answerTask,
  COLLEAGUE_TOKEN,
  readTask,
  startedTask,
  STARTER_TOKEN,
  taskRequest,
  taskStatusOf,
  wireClient
} from './mcp-client.ts'

const INVALID_PARAMS = -32_602

const START_WORKER = {
  method: 'tools/call',
  name: 'start_worker',
  params: {
    name: 'start_worker',
    arguments: {
      repository: REPOSITORY,
      task: 'Start a repository.',
      subject: 'repository start'
    }
  }
}

async function startTask(call: ReturnType<typeof wireClient>) {
  const created = await startedTask(call, START_WORKER)

  await expect
    .poll(() => {
      return taskStatusOf(call, created.taskId)
    })
    .toBe('input_required')

  return created
}

async function startAndWait(url: string) {
  await using agent = await openWorkers(url, [bash('git init --quiet')], {
    limits: SPENT_AFTER_ONE_CALL
  })
  const { taskId } = await startTask(wireClient(agent, STARTER_TOKEN))

  return taskId
}

describe('a worker as an MCP task', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('changes no worker from a connection that reads only, through tasks/update or tasks/cancel', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [bash('git init --quiet')], {
      limits: SPENT_AFTER_ONE_CALL
    })
    const starter = wireClient(agent, STARTER_TOKEN)
    const reader = wireClient(agent, STARTER_TOKEN, '?read_only=true')
    const { taskId } = await startTask(starter)

    const update = await answerTask(reader, taskId)
    const cancel = await reader(taskRequest('tasks/cancel', taskId))

    expect(update.error?.message).toContain('reads only')
    expect(cancel.error?.message).toContain('reads only')
    await expect(taskStatusOf(starter, taskId)).resolves.toBe('input_required')
  })

  it('follows the worker to its outcome, asks at its budget stop, and goes on after tasks/update', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [bash('git init --quiet'), finishTask({ report: 'Started.' })],
      { limits: SPENT_AFTER_ONE_CALL }
    )
    const starter = wireClient(agent, STARTER_TOKEN)
    const colleague = wireClient(agent, COLLEAGUE_TOKEN)

    const created = await startTask(starter)
    const waiting = await readTask(starter, created.taskId)
    const update = await answerTask(starter, created.taskId)

    await expect
      .poll(() => {
        return taskStatusOf(starter, created.taskId)
      })
      .toBe('completed')

    expect(created).toMatchObject({ resultType: 'task', status: 'working' })
    expect(JSON.stringify(waiting)).toContain('Alpha used its budget')
    expect(update.error).toBeUndefined()
    await expect(readTask(starter, created.taskId)).resolves.toMatchObject({
      result: { structuredContent: { report: 'Started.' } }
    })
    await expect(readTask(colleague, created.taskId)).rejects.toThrow(
      'Task not found'
    )
  })

  it('keeps the task, its wait and its answer across a host restart during the wait', async () => {
    const url = await createMigratedDatabase()
    const taskId = await startAndWait(url)
    await using restarted = await openWorkers(
      url,
      [finishTask({ report: 'Started.' })],
      { limits: SPENT_AFTER_ONE_CALL }
    )
    const starter = wireClient(restarted, STARTER_TOKEN)

    const waiting = await taskStatusOf(starter, taskId)
    const listed = await starter({
      method: 'tools/call',
      name: 'list_workers',
      params: { name: 'list_workers', arguments: {} }
    })
    await answerTask(starter, taskId)

    expect(waiting).toBe('input_required')
    expect(JSON.stringify(listed.result)).toContain('Alpha used its budget')
    await expect
      .poll(() => {
        return taskStatusOf(starter, taskId)
      })
      .toBe('completed')
  })

  it('refuses an answer that does not fit its question, and keeps the wait open', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [bash('git init --quiet')], {
      limits: SPENT_AFTER_ONE_CALL
    })
    const starter = wireClient(agent, STARTER_TOKEN)
    const { taskId } = await startTask(starter)

    const update = await answerTask(starter, taskId, {
      action: 'accept',
      content: { reply: 'Go on.' }
    })

    expect(update.error?.code).toBe(INVALID_PARAMS)
    await expect(taskStatusOf(starter, taskId)).resolves.toBe('input_required')
  })

  it('cancels the task of a waiting worker on tasks/cancel, and frees its place', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [bash('git init --quiet')], {
      limits: SPENT_AFTER_ONE_CALL
    })
    const starter = wireClient(agent, STARTER_TOKEN)
    const { taskId } = await startTask(starter)

    const cancel = await starter(taskRequest('tasks/cancel', taskId))

    expect(cancel.error).toBeUndefined()
    await expect(taskStatusOf(starter, taskId)).resolves.toBe('cancelled')
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
  })

  it('asks for the reply of a worker that sleeps on a question, and wakes it with tasks/update', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [
      { text: 'I read it. May I close the task?' },
      finishTask({ report: 'Closed.' })
    ])
    const starter = wireClient(agent, STARTER_TOKEN)

    const { taskId } = await startTask(starter)
    const asking = await readTask(starter, taskId)
    await answerTask(starter, taskId)

    await expect
      .poll(() => {
        return taskStatusOf(starter, taskId)
      })
      .toBe('completed')

    const listed = await starter({
      method: 'tools/call',
      name: 'list_workers',
      params: { name: 'list_workers', arguments: {} }
    })

    expect(JSON.stringify(asking)).toContain('May I close the task?')
    expect(agent.model.state.callCount).toBe(2)
    expect(JSON.stringify(listed.result)).toContain('"report":"Closed."')
  })
})
