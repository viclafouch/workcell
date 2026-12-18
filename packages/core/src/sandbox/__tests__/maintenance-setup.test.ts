import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  bootstrapWorkspace,
  defineWorkspace,
  type SandboxHandle
} from '@tanstack/ai-sandbox'
import {
  maintenanceSetup,
  pnpmMaintenance
} from '#/sandbox/maintenance-setup.ts'
import { createHostFreeProvider } from '#/testing/host-free-sandbox.ts'
import { execInWorkspace } from '#/testing/sandbox-exec.ts'

const AS_SEED = 'git -c user.name=Seed -c user.email=seed@example.com'

const SEED_ORIGIN = `set -eu
git init --quiet --bare --initial-branch=dev origin.git
git init --quiet --initial-branch=dev seed
cd seed
echo one > app.lock
${AS_SEED} add app.lock
${AS_SEED} commit --quiet -m "lock one"
git push --quiet ../origin.git dev`

const INSTALLS_FILE = 'installs.log'

async function pushToOrigin(origin: SandboxHandle, file: string) {
  await execInWorkspace(
    origin,
    `cd seed && echo "$RANDOM" > ${file} && ${AS_SEED} add ${file} && ${AS_SEED} commit --quiet -m ${file} && git push --quiet ../origin.git dev`
  )
}

async function runInOrder(
  worker: SandboxHandle,
  home: string,
  commands: readonly string[]
) {
  for (const command of commands) {
    // oxlint-disable-next-line no-await-in-loop -- the setup commands run in order
    await execInWorkspace(
      worker,
      `HOME="${home}" && PATH="${home}:$PATH" && export HOME PATH && ${command}`
    )
  }
}

async function runMaintenance(worker: SandboxHandle, home: string) {
  const { commands } = maintenanceSetup({
    ref: 'dev',
    lockfile: 'app.lock',
    install: `echo installed >> "${home}/${INSTALLS_FILE}"`
  })
  await runInOrder(worker, home, commands)

  return execInWorkspace(worker, `wc -l < "${home}/${INSTALLS_FILE}"`)
}

describe('the maintenance setup of a worker', () => {
  let origin: SandboxHandle
  let worker: SandboxHandle
  let home: string

  beforeEach(async () => {
    const hostFree = await createHostFreeProvider()
    origin = await hostFree.provider.create({})
    await execInWorkspace(origin, SEED_ORIGIN)
    worker = await hostFree.provider.create({})
    await bootstrapWorkspace(
      worker,
      defineWorkspace({
        source: {
          type: 'git',
          url: `file://${join(origin.id, 'origin.git')}`,
          ref: 'dev'
        }
      })
    )
    const homeSandbox = await hostFree.provider.create({})
    home = homeSandbox.id

    return async () => {
      await hostFree.destroy()
    }
  })

  it('installs on a new lockfile only, after it catches up with the branch', async () => {
    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)
    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)

    await pushToOrigin(origin, 'readme.md')

    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)

    await pushToOrigin(origin, 'app.lock')

    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*2\n$/u)
  })

  it('writes no file again that only looks new to git, as each file does in a container of a committed image', async () => {
    await runMaintenance(worker, home)
    await execInWorkspace(
      worker,
      'cp -p app.lock app.copy && mv app.copy app.lock'
    )
    const before = await execInWorkspace(worker, 'ls -i app.lock')
    await pushToOrigin(origin, 'notes.md')
    await runMaintenance(worker, home)

    await expect(execInWorkspace(worker, 'ls notes.md')).resolves.toBe(
      'notes.md\n'
    )
    await expect(execInWorkspace(worker, 'ls -i app.lock')).resolves.toBe(
      before
    )
  })

  it('drops the metadata of pnpm once the install of a new lockfile succeeds', async () => {
    await pushToOrigin(origin, 'pnpm-lock.yaml')
    await execInWorkspace(
      worker,
      `printf '#!/bin/sh\\necho "$1 $2" >> "${home}/pnpm.log"\\n' > "${home}/pnpm" && chmod +x "${home}/pnpm"`
    )
    const { commands } = pnpmMaintenance({ ref: 'dev' })
    await runInOrder(worker, home, commands)
    await runInOrder(worker, home, commands)

    await expect(
      execInWorkspace(worker, `cat "${home}/pnpm.log"`)
    ).resolves.toBe('install --frozen-lockfile\ncache delete\n')
  })
})
