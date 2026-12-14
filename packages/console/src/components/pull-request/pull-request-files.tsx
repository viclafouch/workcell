import {
  FileDiffIcon,
  FileMinusIcon,
  FilePlusIcon,
  FileSymlinkIcon
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { PullRequestFile } from '@workcell/core'
import { DiffReader } from '#/components/session/diff-reader.tsx'
import { MiddleTruncate } from '#/components/text/middle-truncate.tsx'
import { countOf, formatCount } from '#/lib/count-words.ts'
import { getPullRequestDiffQueryOpts } from '#/queries/pull-requests.ts'

const FILE_ICONS = {
  added: FilePlusIcon,
  removed: FileMinusIcon,
  modified: FileDiffIcon,
  renamed: FileSymlinkIcon,
  copied: FileSymlinkIcon,
  changed: FileDiffIcon
} as const satisfies Record<PullRequestFile['status'], unknown>

type PullRequestDiffProps = {
  url: string
  revision: string | undefined
}

const PullRequestDiff = ({ url, revision }: PullRequestDiffProps) => {
  const diffQuery = useQuery(getPullRequestDiffQueryOpts(url, revision))

  return (
    <DiffReader
      diffQuery={diffQuery}
      readLabel="Read the diff"
      failure={`The diff did not load: ${diffQuery.error?.message}`}
      missing="The pull request gives no diff to read."
      listLabel="Diff of the pull request"
    />
  )
}

type PullRequestFilesProps = PullRequestDiffProps & {
  files: readonly PullRequestFile[]
  fileCount: number
}

export const PullRequestFiles = ({
  files,
  fileCount,
  url,
  revision
}: PullRequestFilesProps) => {
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Changed files" className="flex flex-col">
        {files.map(({ path, status, additions, deletions }) => {
          const Icon = FILE_ICONS[status]

          return (
            <li
              key={path}
              className="flex min-w-0 items-center gap-2 py-1.5 text-sm"
            >
              <Icon
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="sr-only">{status}</span>
              <MiddleTruncate
                text={path}
                className="flex-1 font-mono text-label"
              />
              <span className="shrink-0 tabular text-label">
                <span data-signal="success" className="text-signal">
                  +{formatCount(additions)}
                </span>{' '}
                <span data-signal="danger" className="text-signal">
                  -{formatCount(deletions)}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
      {files.length < fileCount ? (
        <p className="text-sm text-muted-foreground">
          {formatCount(files.length)} of {countOf(fileCount, 'file', 'files')}{' '}
          listed. The diff holds them all.
        </p>
      ) : null}
      <PullRequestDiff url={url} revision={revision} />
    </div>
  )
}
