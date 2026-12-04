import { z } from 'zod'
import { execFileAsync } from '#/exec-file.ts'
import type { SecretStore } from './secret-store.ts'

const SECURITY_BINARY = '/usr/bin/security'

const ITEM_NOT_FOUND_EXIT_CODE = 44

const securityFailureSchema = z.object({
  code: z.unknown(),
  stderr: z.string().optional()
})

export type KeychainParams = {
  appName: string
}

type KeychainSecretStore<Name extends string> = SecretStore<Name> & {
  write: (name: Name, value: string) => Promise<void>
}

export function createKeychainSecretStore<Name extends string>({
  appName
}: KeychainParams): KeychainSecretStore<Name> {
  const toItemArguments = (name: Name) => {
    return ['-a', appName, '-s', `${appName}/${name}`]
  }

  const read = async (name: Name) => {
    try {
      const { stdout } = await execFileAsync(SECURITY_BINARY, [
        'find-generic-password',
        ...toItemArguments(name),
        '-w'
      ])

      return stdout.replace(/\n$/u, '')
    } catch (error) {
      const { code, stderr } = securityFailureSchema.parse(error)

      if (code === ITEM_NOT_FOUND_EXIT_CODE) {
        return
      }

      throw new Error(
        `The Keychain refused to give the secret ${name}: ${stderr?.trim()}`,
        { cause: error }
      )
    }
  }

  const write = async (name: Name, value: string) => {
    const security = execFileAsync(SECURITY_BINARY, ['-i'])
    const hexValue = Buffer.from(value, 'utf8').toString('hex')
    security.child.stdin?.end(
      `add-generic-password -U ${toItemArguments(name).join(' ')} -X ${hexValue}\n`
    )
    let securityError = ''

    try {
      await security
    } catch (error) {
      securityError = securityFailureSchema.parse(error).stderr ?? ''
    }

    const stored = await read(name)

    if (stored !== value) {
      throw new Error(
        `The Keychain did not store the secret ${name}: ${securityError.trim() || 'the stored value differs'}.`
      )
    }
  }

  return { read, write }
}
