import { useQuery } from '@tanstack/react-query'
import { DiffReader } from '#/components/session/diff-reader.tsx'
import { getPullRequestDiffQueryOpts } from '#/queries/pull-requests.ts'

type PullRequestDiffProps = {
  url: string
  revision: string | undefined
}

export const PullRequestDiff = ({ url, revision }: PullRequestDiffProps) => {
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
