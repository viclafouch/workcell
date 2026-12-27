import { mkdtempDisposable, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { buildIdOf } from '../build-id.ts'

const sourcesOf = async (files: Record<string, string>) => {
  const directory = await mkdtempDisposable(join(tmpdir(), 'console-sources-'))
  onTestFinished(async () => {
    await directory.remove()
  })

  await Promise.all(
    Object.entries(files).map(([path, content]) => {
      return writeFile(join(directory.path, path), content)
    })
  )

  return directory.path
}

describe('the build id of the console', () => {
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
