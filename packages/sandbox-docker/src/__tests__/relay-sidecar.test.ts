import { spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { Resolver } from 'node:dns/promises'
import { once } from 'node:events'
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const RELAY_SOURCE_URL = new URL('../relay-sidecar.ts', import.meta.url)

const LOOPBACK = '127.0.0.1'

const RELAY_ADDRESS = '172.20.0.2'

const RELAY_CONFIG = {
  sandboxAddress: RELAY_ADDRESS,
  hosts: ['api.forge.example', '*.registry.example'],
  proxyHost: LOOPBACK,
  proxyPort: 1,
  serverName: 'proxy',
  authority: '',
  certificate: '',
  privateKey: ''
}

async function freeUdpPort() {
  const socket = createSocket('udp4')
  socket.bind(0, LOOPBACK)
  await once(socket, 'listening')
  const { port } = socket.address()
  socket.close()
  await once(socket, 'close')

  return port
}

describe('the names that the relay of a sandbox answers', () => {
  const resolver = new Resolver({ timeout: 500, tries: 1 })

  beforeAll(async () => {
    const directory = await mkdtempDisposable(join(tmpdir(), 'workcell-relay-'))
    const configPath = join(directory.path, 'config.json')
    await writeFile(configPath, JSON.stringify(RELAY_CONFIG))
    const dnsPort = await freeUdpPort()
    const relay = spawn(process.execPath, [
      '--input-type=module-typescript',
      '--eval',
      await readFile(RELAY_SOURCE_URL, 'utf8'),
      configPath,
      String(dnsPort),
      '0'
    ])
    const closed = once(relay, 'close')
    resolver.setServers([`${LOOPBACK}:${dnsPort}`])
    await vi.waitFor(
      async () => {
        await resolver.resolve4('api.forge.example')
      },
      { timeout: 10_000 }
    )

    return async () => {
      relay.kill()
      await closed
      await directory.remove()
    }
  })

  it.each(['api.forge.example', 'API.Forge.Example', 'npm.registry.example'])(
    'sends %s, which the egress allows, to the relay',
    async (name) => {
      await expect(resolver.resolve4(name)).resolves.toStrictEqual([
        RELAY_ADDRESS
      ])
    }
  )

  it.each(['api.project.test', 'forge.example', 'registry.example'])(
    'answers that %s does not exist, as on a machine that cannot find it',
    async (name) => {
      await expect(resolver.resolve4(name)).rejects.toMatchObject({
        code: 'ENOTFOUND'
      })
    }
  )

  it('knows an allowed name that has no IPv6 address, instead of denying it', async () => {
    await expect(resolver.resolve6('api.forge.example')).rejects.toMatchObject({
      code: 'ENODATA'
    })
  })
})
