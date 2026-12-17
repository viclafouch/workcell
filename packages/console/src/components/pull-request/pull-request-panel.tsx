import { useQuery } from '@tanstack/react-query'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'
import { PullRequestDiff } from './pull-request-diff.tsx'
import {
  NoPullRequestNote,
  PullRequestReadView
} from './pull-request-read-view.tsx'

type PullRequestReadProps = {
  repository: string
  url: string
  revision: string | undefined
}

const PullRequestRead = ({
  repository,
  url,
  revision
}: PullRequestReadProps) => {
  const pullRequestQuery = useQuery(getPullRequestQueryOpts(url, revision))

  if (pullRequestQuery.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        The host did not answer. The pull request reads again on its next
        change.
      </p>
    )
  }

  return (
    <PullRequestReadView
      repository={repository}
      url={url}
      read={pullRequestQuery.data}
      diff={<PullRequestDiff url={url} revision={revision} />}
    />
  )
}

type PullRequestPanelProps = {
  repository: string
  url: string | undefined
  revision: string | undefined
  branch: string | undefined
}

export const PullRequestPanel = ({
  repository,
  url,
  revision,
  branch
}: PullRequestPanelProps) => {
  if (url === undefined) {
    return <NoPullRequestNote branch={branch} />
  }

  return (
    <PullRequestRead repository={repository} url={url} revision={revision} />
  )
}
