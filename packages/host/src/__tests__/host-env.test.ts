import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseHostEnv } from '#/host-env.ts'

describe('parseHostEnv', () => {
  it('reads an empty variable as unset, so its default applies', () => {
    const env = parseHostEnv(
      { PATH: '/usr/bin', LOG_LEVEL: '', MODEL: '' },
      { MODEL: z.string().default('a-model') }
    )

    expect(env).toStrictEqual({
      PATH: '/usr/bin',
      LOG_LEVEL: 'info',
      SECRET_STORE: 'keychain',
      MODEL: 'a-model'
    })
  })

  it('refuses a variable outside its schema', () => {
    expect(() => {
      return parseHostEnv({ PATH: '/usr/bin', LOG_LEVEL: 'loud' }, {})
    }).toThrow('LOG_LEVEL')
  })
})
