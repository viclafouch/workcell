import { describe, expect, it } from 'vitest'
import { checkTestSandbox } from '#/machine-check/check-test-sandbox.ts'
import { answerDocker } from './fake-docker.ts'

const APP_TEST_SANDBOX = {
  dockerLabel: 'acme.test-sandbox',
  sandboxName: 'web'
}

describe('the test sandbox check', () => {
  it('passes when no test sandbox runs', async () => {
    await answerDocker('')

    await expect(checkTestSandbox(APP_TEST_SANDBOX)).resolves.toStrictEqual({
      label: 'Test sandbox',
      ok: true
    })
  })

  it('names the command that stops a test sandbox left running', async () => {
    await answerDocker('3f2a9c1b7d4e\n')

    await expect(checkTestSandbox(APP_TEST_SANDBOX)).resolves.toStrictEqual({
      label: 'Test sandbox',
      ok: false,
      fix: 'A web test sandbox still runs: docker rm --force $(docker ps --quiet --filter label=acme.test-sandbox)'
    })
  })
})
