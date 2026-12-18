import { posix } from 'node:path'
import type { RunContext } from '@tanstack/ai-harness'
import type { WorkspaceBinder } from '@tanstack/ai-harness/plugins/coding'
import type {
  SandboxDefinition,
  SandboxHandle,
  SandboxInstanceStore
} from '@tanstack/ai-sandbox'
import { sandboxWorkspaceBackend } from '@tanstack/ai-sandbox/harness'
import { followCurrent, type SandboxBackend } from '#/sandbox/follow-current.ts'
import type { ListSandboxes } from '#/sandbox/library-sandbox.ts'
import {
  readSandboxDiff,
  readSandboxFacts,
  WORKSPACE_ROOT,
  type SandboxFacts
} from '#/sandbox/sandbox-facts.ts'
import {
  workerIdentityEnv,
  type WorkerIdentityEnvParams
} from '#/workers/identity.ts'
import type { NamedWorker, WorkerLogger } from '#/workers/named-worker.ts'
import { captureChanges, type WorkerChanges } from './changes.ts'
import {
  createFresh,
  discardSandbox,
  prebuildWaitOf,
  type PrebuildReady
} from './fresh-sandbox.ts'
import type {
  RepositorySandbox,
  RepositorySandboxes
} from './repository-sandboxes.ts'
import { leakedSecretsOf, secretValuesOf } from './sandbox-secrets.ts'
import { createSetupSessions } from './sandbox-setup.ts'
import {
  openWithRetry,
  untilStopped,
  type SetupAttempt
} from './setup-retry.ts'
import { endedSetup, type SandboxSetupStepState } from './setup-state.ts'
import { setupSteps } from './setup-steps.ts'
import { sandboxKeyOf } from './stop-sandboxes.ts'
import { workerBranchPlugin } from './worker-branch.ts'

export type SandboxInSetup = Pick<
  SandboxSetupStepState,
  'step' | 'commands'
> & {
  state: 'setup'
  id: string | undefined
  elapsedMs: number
}

export type SandboxReady = SandboxFacts & { state: 'ready'; id: string }

type OpenedSandbox = {
  handle: SandboxHandle
  backend: SandboxBackend
  repositorySandbox: RepositorySandbox
}

type CreateWorkerSandboxParams = {
  sandboxes: RepositorySandboxes
  prebuildReady: PrebuildReady
  repositoryOf: (threadId: string) => Promise<string>
  listSandboxes: ListSandboxes
  instances: SandboxInstanceStore
  changes: WorkerChanges
  gitIdentity: WorkerIdentityEnvParams
  logger: WorkerLogger
}

function cloneRefOf(sandbox: SandboxDefinition) {
  const source = sandbox.workspace?.source

  return source?.type === 'git' ? source.ref : undefined
}

function setupViewOf(
  key: string,
  listed: Awaited<ReturnType<ListSandboxes>>,
  { step, commands, startedAt }: SandboxSetupStepState
): SandboxInSetup {
  return {
    state: 'setup',
    id: listed.find((listedSandbox) => {
      return listedSandbox.key === key
    })?.id,
    step,
    ...(commands === undefined ? {} : { commands }),
    elapsedMs: Date.now() - startedAt
  }
}

export function createWorkerSandbox({
  sandboxes,
  prebuildReady,
  repositoryOf,
  listSandboxes,
  instances,
  changes,
  gitIdentity,
  logger
}: CreateWorkerSandboxParams) {
  const opened = new Map<string, OpenedSandbox>()
  const setupSessions = createSetupSessions()
  const { isInSetup } = setupSessions

  const logOf = ({ threadId, name }: NamedWorker) => {
    return logger.child({ module: 'agents', threadId, name })
  }

  const repositorySandboxOf = async (threadId: string) => {
    const repository = await repositoryOf(threadId)
    const repositorySandbox = sandboxes[repository]

    if (repositorySandbox === undefined) {
      throw new Error(`No sandbox runs the repository ${repository}.`)
    }

    return repositorySandbox
  }

  const contextOf = (run: RunContext) => {
    return { threadId: run.threadId, runId: run.runId, store: instances }
  }

  const openWithSteps = async (
    repositorySandbox: RepositorySandbox,
    run: RunContext,
    attempt: SetupAttempt
  ) => {
    const { sandbox } = repositorySandbox
    const live = await sandbox.ensureExisting(contextOf(run))
    const handle =
      live ??
      (await createFresh({
        sandbox,
        setupLabels: repositorySandbox.setupLabels,
        waitForPrebuild: prebuildWaitOf(repositorySandbox, prebuildReady, run),
        run,
        attempt,
        instances,
        changes,
        log: logOf(run)
      }))
    attempt.steps.start({ step: 'bind' })
    await handle.env.set(workerIdentityEnv(gitIdentity))
    const backend = sandboxWorkspaceBackend(handle, { owned: true })
    attempt.signal.throwIfAborted()
    opened.set(run.threadId, { handle, backend, repositorySandbox })
    attempt.steps.end()

    return { live, backend }
  }

  const openOnce = async (
    repositorySandbox: RepositorySandbox,
    run: RunContext
  ) => {
    const { sandbox, stepLimitsMs = {} } = repositorySandbox
    const controller = new AbortController()
    const steps = setupSteps({
      stepLimitsMs,
      secretValues: secretValuesOf(sandbox),
      controller,
      log: logOf(run),
      record: setupSessions.recordOf(run.threadId)
    })
    const signal = AbortSignal.any([controller.signal, run.signal])

    try {
      return await untilStopped(
        openWithSteps(repositorySandbox, run, { steps, signal }),
        signal
      )
    } catch (error) {
      steps.fail(error)
      await discardSandbox({
        sandbox,
        threadId: run.threadId,
        listSandboxes,
        instances,
        log: logOf(run)
      })
      throw error
    }
  }

  const openUntilSetupEnds = async (
    repositorySandbox: RepositorySandbox,
    run: RunContext
  ) => {
    try {
      return await openWithRetry({
        openOnce: async () => {
          return openOnce(repositorySandbox, run)
        },
        signal: run.signal,
        log: logOf(run),
        endBlocked: async () => {
          await setupSessions.endBlocked(run.threadId)
        }
      })
    } finally {
      await setupSessions.recordOf(run.threadId)(endedSetup(Date.now()))
    }
  }

  const open = async (
    repositorySandbox: RepositorySandbox,
    run: RunContext
  ) => {
    const { live, backend } = await openUntilSetupEnds(repositorySandbox, run)
    logOf(run).info(
      { path: live === null ? 'fresh sandbox' : 'reattach' },
      'worker sandbox bound'
    )

    return followCurrent(WORKSPACE_ROOT, () => {
      return opened.get(run.threadId)?.backend ?? backend
    })
  }

  const bind: WorkspaceBinder['bind'] = async ({ run }) => {
    return open(await repositorySandboxOf(run.threadId), run)
  }

  const workspace: WorkspaceBinder = { bind, reattach: bind }

  const save = async (worker: NamedWorker) => {
    const current = opened.get(worker.threadId)

    if (current === undefined) {
      return null
    }

    const log = logOf(worker)

    try {
      const captured = await captureChanges(current.handle)

      if (captured === null) {
        return null
      }

      const leaked = leakedSecretsOf(
        current.repositorySandbox.sandbox,
        captured.content
      )

      if (leaked.length > 0) {
        log.error(
          { secrets: leaked },
          'worker changes hold a secret, not saved'
        )

        return null
      }

      await changes.save(worker.threadId, captured)
      log.info(
        { branch: captured.branch, bytes: captured.bundle.byteLength },
        'worker changes saved'
      )

      return captured.branch === cloneRefOf(current.repositorySandbox.sandbox)
        ? null
        : (captured.branch ?? null)
    } catch (error) {
      log.error({ error }, 'worker changes not saved')

      return null
    }
  }

  const liveSandboxOf = async (threadId: string) => {
    const current = opened.get(threadId)
    const listed = current === undefined ? [] : await listSandboxes()
    const isLive = listed.some(({ id, isRunning }) => {
      return isRunning && id === current?.handle.id
    })

    return isLive ? (current ?? null) : null
  }

  const rebind = async (run: RunContext) => {
    const current = opened.get(run.threadId)

    if (current !== undefined && (await liveSandboxOf(run.threadId)) === null) {
      await open(current.repositorySandbox, run)
    }
  }

  const inspect = async (
    threadId: string
  ): Promise<SandboxInSetup | SandboxReady | null> => {
    const running = setupSessions.runningStepOf(threadId)

    if (running !== undefined) {
      const { sandbox } = await repositorySandboxOf(threadId)

      return setupViewOf(
        sandboxKeyOf(sandbox, threadId),
        await listSandboxes(),
        running
      )
    }

    const current = await liveSandboxOf(threadId)

    if (current === null) {
      return null
    }

    try {
      const facts = await readSandboxFacts(
        current.handle,
        cloneRefOf(current.repositorySandbox.sandbox) ?? 'HEAD'
      )

      return { state: 'ready', id: current.handle.id, ...facts }
    } catch (error) {
      logger
        .child({ module: 'agents', threadId })
        .warn({ error }, 'sandbox facts not read')

      return null
    }
  }

  const readDiff = async (threadId: string) => {
    const current = await liveSandboxOf(threadId)

    return current === null || isInSetup(threadId)
      ? null
      : readSandboxDiff(
          current.handle,
          cloneRefOf(current.repositorySandbox.sandbox) ?? 'HEAD'
        )
  }

  const forget = async (worker: NamedWorker) => {
    opened.delete(worker.threadId)
    await changes.remove(worker.threadId)
    await Promise.all(
      Object.values(sandboxes).map(({ sandbox }) => {
        return instances.delete(sandboxKeyOf(sandbox, worker.threadId))
      })
    )
    logOf(worker).info({}, 'worker changes deleted')
  }

  const branchPlugin = workerBranchPlugin(opened)

  const readFile = async (threadId: string, path: string) => {
    const current = opened.get(threadId)

    if (current === undefined) {
      throw new Error(
        `The worker of the thread ${threadId} has no open sandbox.`
      )
    }

    return current.backend.readFile(posix.resolve(WORKSPACE_ROOT, path))
  }

  return {
    workspace,
    secretValues: Object.values(sandboxes).flatMap(({ sandbox }) => {
      return secretValuesOf(sandbox)
    }),
    plugin: setupSessions.plugin,
    onSetupChange: setupSessions.onSetupChange,
    branchPlugin,
    rebind,
    save,
    isInSetup,
    inspect,
    readDiff,
    forget,
    readFile
  }
}

export type WorkerSandbox = ReturnType<typeof createWorkerSandbox>
