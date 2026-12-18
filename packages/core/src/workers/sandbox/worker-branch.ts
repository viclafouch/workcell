import { createCapability } from '@tanstack/ai'
import { definePlugin } from '@tanstack/ai-harness'
import type { SandboxHandle } from '@tanstack/ai-sandbox'
import { WORKSPACE_ROOT } from '#/sandbox/sandbox-facts.ts'

const CURRENT_BRANCH_COMMAND = 'git branch --show-current'

export const WorkerBranch = createCapability<
  () => Promise<string | undefined>
>()('workcell/worker-branch')

type OpenedHandles = ReadonlyMap<string, { handle: SandboxHandle }>

async function currentBranchOf(handle: SandboxHandle) {
  const { exitCode, stdout } = await handle.process.exec(
    CURRENT_BRANCH_COMMAND,
    { cwd: WORKSPACE_ROOT }
  )
  const branch = stdout.trim()

  return exitCode === 0 && branch !== '' ? branch : undefined
}

export function workerBranchPlugin(opened: OpenedHandles) {
  return definePlugin({
    name: 'workcell/worker-branch',
    provides: [WorkerBranch],
    setup: (setupContext) => {
      setupContext.provide(WorkerBranch, async () => {
        const current = opened.get(setupContext.session.threadId)

        return current === undefined
          ? undefined
          : currentBranchOf(current.handle)
      })
    }
  })
}
