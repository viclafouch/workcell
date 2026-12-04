import { execFileAsync } from '#/exec-file.ts'
import type { CheckResult } from './check-result.ts'

type CheckCommandParams = {
  label: string
  command: string
  args: string[]
  fix: string
}

const CHECK_TIMEOUT_MS = 30_000

async function succeeds(command: string, args: string[]) {
  try {
    await execFileAsync(command, args, {
      timeout: CHECK_TIMEOUT_MS,
      maxBuffer: Number.POSITIVE_INFINITY
    })

    return true
  } catch {
    return false
  }
}

export async function checkCommand({
  label,
  command,
  args,
  fix
}: CheckCommandParams): Promise<CheckResult> {
  if (await succeeds(command, args)) {
    return { label, ok: true }
  }

  return { label, ok: false, fix }
}
