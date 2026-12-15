import { describe, expect, it } from 'vitest'
import { sandboxContainerDefinition } from '#/sandbox/sandbox-container.ts'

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
      memoryGib: 2,
      cacheVolumes: []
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

  it('mounts each cache volume at its path', () => {
    const { HostConfig } = sandboxContainerDefinition({
      ...SANDBOX,
      cacheVolumes: [
        { name: 'project-pnpm-store', mountPath: '/home/agent/.pnpm-store' },
        { name: 'project-cargo-registry', mountPath: '/home/agent/.cargo' }
      ]
    })

    expect(HostConfig?.Mounts).toStrictEqual([
      {
        Type: 'volume',
        Source: 'project-pnpm-store',
        Target: '/home/agent/.pnpm-store'
      },
      {
        Type: 'volume',
        Source: 'project-cargo-registry',
        Target: '/home/agent/.cargo'
      }
    ])
  })

  it('makes git give up on a stalled transfer, unless the distribution sets its own speed', () => {
    const byDefault = sandboxContainerDefinition({
      ...SANDBOX,
      cacheVolumes: []
    })
    const distribution = sandboxContainerDefinition({
      ...SANDBOX,
      sandboxEnv: { GIT_HTTP_LOW_SPEED_TIME: '300' },
      cacheVolumes: []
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
