import { createHash } from 'node:crypto'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const GENERATED_SOURCES = /(?:cn-tables|\.gen)\.ts$/u

const BUILD_ID_LENGTH = 16

export function buildIdOf(directory: string) {
  const hash = createHash('sha256')
  const sources = globSync('**/*.{ts,tsx,css}', { cwd: directory })
    .filter((path) => {
      return !GENERATED_SOURCES.test(path)
    })
    .toSorted()

  for (const path of sources) {
    hash.update(path)
    hash.update(readFileSync(join(directory, path)))
  }

  return hash.digest('hex').slice(0, BUILD_ID_LENGTH)
}
