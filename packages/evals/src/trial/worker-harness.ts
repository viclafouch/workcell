import { createHarness, type SimpleHarnessResult } from 'vitest-evals/harness'
import type {
  HarnessPlugin,
  HarnessUser,
  PermissionMode
} from '@tanstack/ai-harness'
import type { SandboxConfig } from '@tanstack/ai-sandbox'
import {
  HOST_USER,
  type openWorkcell,
  type RepositorySandboxes
} from '@workcell/core'
import type { EvalCase } from '#/cases/eval-case.ts'
import { CASE_ARTIFACT } from './case-artifact.ts'
import type { Grade } from './grade.ts'
import {
  InfrastructureError,
  matchIsInfrastructureError
} from './infrastructure-error.ts'
import { transcriptEvents } from './transcript-events.ts'
import { trialPlugin } from './trial-plugin.ts'
import { trialSandbox, type TrialSandbox } from './trial-sandbox.ts'

type Workcell = Awaited<ReturnType<typeof openWorkcell>>

export type TrialWorkcell = Pick<
  Workcell,
  'host' | 'harness' | 'workers' | 'viewWorkers'
> &
  AsyncDisposable

export type OpenTrialWorkcell = (trial: {
  sandboxes: RepositorySandboxes
  plugins: readonly HarnessPlugin[]
  permissionMode: PermissionMode
}) => Promise<TrialWorkcell>

export type TrialOutput = Grade

type WorkerHarnessParams = {
  name: string
  starter: HarnessUser
  sandboxAt: (evalCase: EvalCase) => SandboxConfig
  openWorkcell: OpenTrialWorkcell
}

async function openTrial(
  openWorkcell: OpenTrialWorkcell,
  trial: Parameters<OpenTrialWorkcell>[0]
) {
  try {
    return await openWorkcell(trial)
  } catch (error) {
    throw new InfrastructureError('The host of the trial did not open.', {
      cause: error
    })
  }
}

async function trialResultOf(
  workcell: TrialWorkcell,
  sandbox: TrialSandbox,
  { name, input, threadId }: { name: string; input: EvalCase; threadId: string }
) {
  const grade = await sandbox.grade(threadId)
  const view = await workcell.host.observe(workcell.harness, {
    user: HOST_USER,
    threadId
  })
  const { usage } = await view.snapshot()
  const workers = await workcell.viewWorkers()
  const spentUsd = workers.find((worker) => {
    return worker.threadId === threadId
  })?.spentUsd

  return {
    output: grade,
    events: [
      { type: 'message', role: 'user', content: input.instruction },
      ...transcriptEvents(await view.transcript())
    ],
    usage: {
      model: name,
      inputTokens: usage.total.promptTokens,
      outputTokens: usage.total.completionTokens,
      totalTokens: usage.total.totalTokens,
      ...(spentUsd === undefined ? {} : { costUsd: spentUsd })
    }
  } satisfies SimpleHarnessResult<TrialOutput>
}

async function abortOf(signal: AbortSignal | undefined) {
  const { promise, resolve } = Promise.withResolvers<null>()

  if (signal?.aborted === true) {
    resolve(null)
  }

  signal?.addEventListener('abort', () => {
    resolve(null)
  })

  return promise
}

export function workerHarness({
  name,
  starter,
  sandboxAt,
  openWorkcell
}: WorkerHarnessParams) {
  return createHarness<EvalCase, TrialOutput>({
    name,
    run: async ({ input, signal, setArtifact }) => {
      setArtifact(CASE_ARTIFACT, input.name)
      const startedAt = performance.now()
      const sandbox = trialSandbox(sandboxAt(input), input)
      await using workcell = await openTrial(openWorkcell, {
        sandboxes: { [input.repository]: { sandbox: sandbox.definition } },
        plugins: [trialPlugin],
        permissionMode: 'bypass'
      })

      try {
        const { threadId, firstTurn } = await workcell.workers.startWorker({
          starter,
          repository: input.repository,
          task: input.instruction
        })
        setArtifact('threadId', threadId)

        try {
          await Promise.race([firstTurn, abortOf(signal)])

          if (signal?.aborted === true) {
            await workcell.workers.stopWorker({ threadId, user: starter })
            signal.throwIfAborted()
          }

          return {
            ...(await trialResultOf(workcell, sandbox, {
              name,
              input,
              threadId
            })),
            timings: { totalMs: performance.now() - startedAt }
          }
        } finally {
          await workcell.host.sessions.delete({ user: HOST_USER, threadId })
        }
      } catch (error) {
        throw matchIsInfrastructureError(error)
          ? error
          : new InfrastructureError('The trial broke before its end.', {
              cause: error
            })
      }
    }
  })
}
