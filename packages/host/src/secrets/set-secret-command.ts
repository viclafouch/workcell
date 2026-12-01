import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { createKeychainSecretStore } from './keychain-secret-store.ts'

const TRAILING_NEWLINE = /\r?\n$/u

async function askHidden(question: string) {
  const prompt = createInterface({
    input: process.stdin,
    output: new Writable({
      write: (_chunk, _encoding, done) => {
        done()
      }
    }),
    terminal: true
  })
  process.stdout.write(question)

  try {
    return await prompt.question('')
  } finally {
    prompt.close()
    process.stdout.write('\n')
  }
}

async function readSecretValue(name: string) {
  if (!process.stdin.isTTY) {
    const piped = await text(process.stdin)

    return piped.replace(TRAILING_NEWLINE, '')
  }

  const value = await askHidden(`${name}: `)
  const again = await askHidden(`${name} again: `)

  if (value !== again) {
    throw new Error(`The two values of ${name} differ.`)
  }

  return value
}

type SetSecretCommandParams<Name extends string> = {
  appName: string
  names: readonly Name[]
  name: string | undefined
  usage: string
}

export async function runSetSecretCommand<Name extends string>({
  appName,
  names,
  name,
  usage
}: SetSecretCommandParams<Name>) {
  const secretName = names.find((candidate) => {
    return candidate === name
  })

  if (secretName === undefined) {
    process.stderr.write(`Usage: ${usage}\nThe names: ${names.join(', ')}\n`)
    process.exitCode = 1

    return
  }

  const value = await readSecretValue(secretName)

  if (value === '') {
    throw new Error(`The value of ${secretName} is empty.`)
  }

  await createKeychainSecretStore<Name>({ appName }).write(secretName, value)
  process.stdout.write(`The Keychain stores ${secretName}.\n`)
}
