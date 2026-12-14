import { describe, expect, it } from 'vitest'
import { checkDockerMemory } from '#/machine-check/check-docker-memory.ts'
import { answerDocker } from './fake-docker.ts'

const SIXTEEN_GB_SETTING_BYTES = '16747995136\n'

const EIGHT_GB_SETTING_BYTES = '8319504384\n'

const SIXTEEN_GB = {
  requiredGb: 16,
  commands: { setup: 'acme machine:setup' }
}

describe('the Docker memory check', () => {
  it('passes the memory that Docker Desktop reports for a 16 GB setting', async () => {
    await answerDocker(SIXTEEN_GB_SETTING_BYTES)

    await expect(checkDockerMemory(SIXTEEN_GB)).resolves.toStrictEqual({
      label: 'Memory',
      ok: true
    })
  })

  it('names the memory of Docker and the setup command', async () => {
    await answerDocker(EIGHT_GB_SETTING_BYTES)

    await expect(checkDockerMemory(SIXTEEN_GB)).resolves.toStrictEqual({
      label: 'Memory',
      ok: false,
      fix: 'Docker has 7.7 GB: acme machine:setup'
    })
  })
})
