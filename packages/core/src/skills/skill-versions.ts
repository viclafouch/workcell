import { z } from 'zod'
import type { MetadataStore } from '@tanstack/ai'

const NAMESPACE = 'workcell/skills'

const KEY = 'versions'

const versionsSchema = z.record(
  z.string(),
  z.object({
    files: z.record(z.string(), z.string()),
    changedAt: z.string().optional(),
    changedFiles: z.array(z.string()).optional()
  })
)

type Versions = z.infer<typeof versionsSchema>

type SkillDigests = Readonly<Record<string, string>>

function changedFilesOf(last: SkillDigests, loaded: SkillDigests) {
  return [...new Set([...Object.keys(last), ...Object.keys(loaded)])]
    .filter((file) => {
      return last[file] !== loaded[file]
    })
    .toSorted()
}

export function skillVersions(store: MetadataStore) {
  const read = async () => {
    const versioned =
      store.getVersioned === undefined
        ? { value: await store.get(NAMESPACE, KEY), revision: null }
        : await store.getVersioned(NAMESPACE, KEY)

    return {
      versions: versionsSchema.parse(versioned?.value ?? {}),
      revision: versioned?.revision ?? null
    }
  }

  const write = async (versions: Versions, revision: string | null) => {
    if (store.setIf === undefined) {
      await store.set(NAMESPACE, KEY, versions)

      return true
    }

    const written = await store.setIf(NAMESPACE, KEY, versions, revision)

    return written.ok
  }

  const record = async (
    skill: string,
    loaded: SkillDigests
  ): Promise<readonly string[]> => {
    const { versions, revision } = await read()
    const last = versions[skill]
    const changedFiles =
      last === undefined ? [] : changedFilesOf(last.files, loaded)

    if (last !== undefined && changedFiles.length === 0) {
      return []
    }

    const next = {
      ...versions,
      [skill]:
        last === undefined
          ? { files: { ...loaded } }
          : {
              files: { ...loaded },
              changedAt: Temporal.Now.instant().toString(),
              changedFiles
            }
    }

    return (await write(next, revision)) ? changedFiles : record(skill, loaded)
  }

  const changedSince = async (since: Temporal.Instant) => {
    const { versions } = await read()

    return Object.entries(versions).flatMap(
      ([skill, { changedAt, changedFiles }]) => {
        return changedAt !== undefined &&
          Temporal.Instant.compare(Temporal.Instant.from(changedAt), since) >= 0
          ? [{ skill, at: changedAt, files: changedFiles ?? [] }]
          : []
      }
    )
  }

  return { record, changedSince }
}

export type SkillVersions = ReturnType<typeof skillVersions>
