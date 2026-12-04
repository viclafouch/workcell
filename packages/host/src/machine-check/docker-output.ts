import { execFileAsync } from '#/exec-file.ts'

const DOCKER_TIMEOUT_MS = 30_000

export async function dockerOutput(args: string[]) {
  try {
    const { stdout } = await execFileAsync('docker', args, {
      timeout: DOCKER_TIMEOUT_MS
    })

    return stdout
  } catch {
    return null
  }
}
