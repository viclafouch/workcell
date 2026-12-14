import type { UseQueryResult } from '@tanstack/react-query'
import { Button } from '#/components/ui/button.tsx'
import { Spinner } from '#/components/ui/spinner.tsx'
import { splitPatchByFile } from '#/lib/diff.ts'
import { LazyDiffCode } from './lazy-diff-code.tsx'

const FILES_IN_FIRST_VIEW = 2

type DiffReaderProps = {
  diffQuery: UseQueryResult<string | null>
  readLabel: string
  failure: string
  missing: string
  listLabel: string
}

export const DiffReader = ({
  diffQuery,
  readLabel,
  failure,
  missing,
  listLabel
}: DiffReaderProps) => {
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={diffQuery.isFetching}
        onClick={() => {
          void diffQuery.refetch()
        }}
      >
        {diffQuery.isFetching ? <Spinner /> : null}
        {diffQuery.data === undefined ? readLabel : 'Read it again'}
      </Button>
      {diffQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {diffQuery.data === null ? (
        <p className="text-sm text-muted-foreground">{missing}</p>
      ) : null}
      {typeof diffQuery.data === 'string' ? (
        <ul aria-label={listLabel} className="flex flex-col gap-3">
          {splitPatchByFile(diffQuery.data).map(({ path, patch }, index) => {
            return (
              <li key={path}>
                <LazyDiffCode
                  patch={patch}
                  path={path}
                  className={
                    index < FILES_IN_FIRST_VIEW ? undefined : 'defer-render'
                  }
                />
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
