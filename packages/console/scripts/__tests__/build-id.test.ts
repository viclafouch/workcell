import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildIdOf } from '../build-id.ts'

const sourceDirectories: string[] = []

const sourcesOf = async (files: Record<string, string>) => {
  const directory = await mkdtemp(join(tmpdir(), 'console-sources-'))
  sourceDirectories.push(directory)

  await Promise.all(
    Object.entries(files).map(([path, content]) => {
      return writeFile(join(directory, path), content)
    })
  )

  return directory
}

describe('the build id of the console', () => {
  afterEach(async () => {
    await Promise.all(
      sourceDirectories.splice(0).map((directory) => {
        return rm(directory, { recursive: true, force: true })
      })
    )
  })

  it('is the same for each read of the same sources, as the client and the server bundles read them', async () => {
    const directory = await sourcesOf({ 'app.tsx': 'export const app = 1' })

    expect(buildIdOf(directory)).toBe(buildIdOf(directory))
  })

  it('changes with a source, and not with a file the build generates', async () => {
    const first = await sourcesOf({ 'app.tsx': 'export const app = 1' })
    const changed = await sourcesOf({ 'app.tsx': 'export const app = 2' })
    const generated = await sourcesOf({
      'app.tsx': 'export const app = 1',
      'cn-tables.ts': 'export const tables = []',
      'routeTree.gen.ts': 'export const routes = []'
    })

    expect(buildIdOf(changed)).not.toBe(buildIdOf(first))
    expect(buildIdOf(generated)).toBe(buildIdOf(first))
  })
})
