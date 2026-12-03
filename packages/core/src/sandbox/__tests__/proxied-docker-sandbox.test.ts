import { describe, expect, it } from 'vitest'
import { sandboxContainerDefinition } from '#/sandbox/proxied-docker-sandbox.ts'

const SANDBOX = {
  key: 'worker-sandbox',
  image: 'project-sandbox',
  keepAliveCommand: ['tail', '-f', '/dev/null'],
  sandboxEnv: {},
  labels: {},
  egressName: 'workcell-egress-test',
  dnsAddress: '10.0.0.2'
}

describe('the container definition of a proxied Docker sandbox', () => {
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
