import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { WorkerMetadata } from '@workcell/core'
import {
  createHostFreeSandbox,
  runWorkerToolCall
} from '@workcell/core/testing'
import { pullRequestMergeGate } from '#/plugins/merge-gate.ts'

const EXECUTABLE_MODE = 0o755

const SYSTEM_PATH = '/usr/bin:/bin'

const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/42'

const FAKE_GH = `#!/bin/sh
case "$2" in
  merge) echo "Merged $3" ;;
  *) echo "Viewed $3" ;;
esac
`

const WORKER_METADATA: WorkerMetadata = {
  name: 'Alpha',
  task: 'Take TASK-7 to a merged pull request.',
  repository: 'acme/app',
  branch: 'task-7-login'
}

let fakeBin: string

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

function runBash(command: string) {
  return runWorkerToolCall({
    hostFree,
    toolCall: { name: 'bash', input: { command } },
    mode: 'bypass',
    metadata: WORKER_METADATA,
    plugins: [pullRequestMergeGate]
  })
}

describe('the merge gate of a worker', () => {
  beforeAll(async () => {
    fakeBin = await mkdtemp(join(tmpdir(), 'fake-gh-'))
    await writeFile(join(fakeBin, 'gh'), FAKE_GH)
    await chmod(join(fakeBin, 'gh'), EXECUTABLE_MODE)
    hostFree = await createHostFreeSandbox({
      PATH: `${fakeBin}:${SYSTEM_PATH}`
    })
  })

  afterAll(async () => {
    await hostFree.destroy()
    await rm(fakeBin, { recursive: true, force: true })
  })

  it.each([
    [
      'a plain merge',
      `gh pr merge ${PULL_REQUEST_URL} --squash --match-head-commit head-1`
    ],
    ['a merge with its output redirected', `gh pr merge 42 --squash 2>&1`],
    ['a merge after a step', 'cd app && gh pr merge 42 --auto'],
    ['a merge that calls gh by its path', '/usr/bin/gh pr merge 42 --squash'],
    ['a merge wrapped in a shell string', 'bash -c "gh pr merge 42 --squash"']
  ])('refuses %s, and runs nothing', async (_case, command) => {
    const run = await runBash(command)

    expect(run.result).toContain('the host merges the pull request')
    expect(run.result).not.toContain('Merged')
  })

  it('lets the other gh commands through', async () => {
    const view = await runBash('gh pr view 42 --json mergeable')

    expect(view.result).toContain('Viewed 42')
  })
})
