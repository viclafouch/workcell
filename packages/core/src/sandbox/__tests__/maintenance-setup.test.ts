import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  bootstrapWorkspace,
  defineWorkspace,
  type SandboxHandle
} from '@tanstack/ai-sandbox'
import { maintenanceSetup } from '#/sandbox/maintenance-setup.ts'
import { createHostFreeProvider } from '#/testing/host-free-sandbox.ts'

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

let hostFree: Awaited<ReturnType<typeof createHostFreeProvider>>

async function exec(handle: SandboxHandle, command: string) {
  const { exitCode, stdout, stderr } = await handle.process.exec(command, {
    cwd: '/workspace'
  })

  if (exitCode !== 0) {
    throw new Error(`The command failed with the exit code ${exitCode}.`, {
      cause: stderr
    })
  }

  return stdout
}

async function pushToOrigin(origin: SandboxHandle, file: string) {
  await exec(
    origin,
    `cd seed && echo "$RANDOM" > ${file} && ${AS_SEED} add ${file} && ${AS_SEED} commit --quiet -m ${file} && git push --quiet ../origin.git dev`
  )
}

async function runMaintenance(worker: SandboxHandle, home: string) {
  const setup = maintenanceSetup({
    ref: 'dev',
    lockfile: 'app.lock',
    install: `echo installed >> "${home}/${INSTALLS_FILE}"`
  })

  for (const command of setup) {
    // oxlint-disable-next-line no-await-in-loop -- the setup commands run in order
    await exec(worker, `HOME="${home}" && export HOME && ${command}`)
  }

  return exec(worker, `wc -l < "${home}/${INSTALLS_FILE}"`)
}

describe('the maintenance setup of a worker', () => {
  let origin: SandboxHandle
  let worker: SandboxHandle
  let home: string

  beforeAll(async () => {
    hostFree = await createHostFreeProvider()
    origin = await hostFree.provider.create({})
    await exec(origin, SEED_ORIGIN)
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
  })

  afterAll(async () => {
    await hostFree.destroy()
  })

  it('installs on a new lockfile only, after it catches up with the branch', async () => {
    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)
    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)

    await pushToOrigin(origin, 'readme.md')

    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*1\n$/u)

    await pushToOrigin(origin, 'app.lock')

    await expect(runMaintenance(worker, home)).resolves.toMatch(/^\s*2\n$/u)
  })
})
