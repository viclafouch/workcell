import { describe, expect, it } from 'vitest'
import { sandboxContainerDefinition } from '#/sandbox-container.ts'

const SANDBOX = {
  key: 'worker-sandbox',
  host: 'project-host',
  memoryGib: 6,
  image: 'project-sandbox',
  keepAliveCommand: ['tail', '-f', '/dev/null'],
  sandboxEnv: {},
  labels: {},
  egressName: 'workcell-egress-test',
  dnsAddress: '10.0.0.2'
}

describe('the container definition of a proxied Docker sandbox', () => {
  it('carries the host that owns it, and caps its memory at the size the distribution sets, with no swap', () => {
    const { Labels, HostConfig } = sandboxContainerDefinition({
      ...SANDBOX,
      memoryGib: 2
    })

    expect(Labels).toMatchObject({
      'workcell.sandbox': 'worker-sandbox',
      'workcell.host': 'project-host'
    })
    expect(HostConfig).toMatchObject({
      Memory: 2_147_483_648,
      MemorySwap: 2_147_483_648
    })
  })

  it('drops every capability, blocks a gain of privileges and caps the processes', () => {
    const { HostConfig } = sandboxContainerDefinition(SANDBOX)

    expect(HostConfig).toMatchObject({
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      PidsLimit: 4096
    })
  })

  it('shares no volume with another sandbox', () => {
    const { HostConfig } = sandboxContainerDefinition(SANDBOX)

    expect(HostConfig).not.toHaveProperty('Mounts')
    expect(HostConfig).not.toHaveProperty('Binds')
  })

  it('makes git give up on a stalled transfer, unless the distribution sets its own speed', () => {
    const byDefault = sandboxContainerDefinition(SANDBOX)
    const distribution = sandboxContainerDefinition({
      ...SANDBOX,
      sandboxEnv: { GIT_HTTP_LOW_SPEED_TIME: '300' }
    })

    expect(byDefault.Env).toStrictEqual(
      expect.arrayContaining([
        'GIT_HTTP_LOW_SPEED_LIMIT=1000',
        'GIT_HTTP_LOW_SPEED_TIME=60'
      ])
    )
    expect(distribution.Env).toStrictEqual(
      expect.arrayContaining([
        'GIT_HTTP_LOW_SPEED_LIMIT=1000',
        'GIT_HTTP_LOW_SPEED_TIME=300'
      ])
    )
  })
})
