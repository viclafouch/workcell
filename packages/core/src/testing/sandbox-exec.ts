import type { SandboxHandle } from '@tanstack/ai-sandbox'
import { WORKSPACE_ROOT } from '#/sandbox/sandbox-facts.ts'

export async function execInWorkspace(handle: SandboxHandle, command: string) {
  const { exitCode, stdout, stderr } = await handle.process.exec(command, {
    cwd: WORKSPACE_ROOT
  })

  if (exitCode !== 0) {
    throw new Error(`The command failed with the exit code ${exitCode}.`, {
      cause: stderr
    })
  }

  return stdout
}
