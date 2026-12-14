import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { onTestFinished, vi } from 'vitest'

const EXECUTABLE_BY_EVERYONE = 0o755

export async function answerDocker(stdout: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'fake-docker-'))
  const docker = path.join(folder, 'docker')
  await writeFile(docker, `#!/bin/sh\nprintf '%s' '${stdout}'\n`)
  await chmod(docker, EXECUTABLE_BY_EVERYONE)
  vi.stubEnv('PATH', folder)
  onTestFinished(async () => {
    await rm(folder, { recursive: true, force: true })
  })
}
