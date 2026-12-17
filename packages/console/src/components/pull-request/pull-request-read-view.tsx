import type React from 'react'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import type { PullRequestRead as PullRequestReadResult } from '#/server/pull-request-read.ts'
import { PullRequestArticle } from './pull-request-article.tsx'

type PullRequestReadViewProps = {
  repository: string
  url: string
  read: PullRequestReadResult | null | undefined
  diff?: React.ReactNode
}

export const PullRequestReadView = ({
  repository,
  url,
  read,
  diff
}: PullRequestReadViewProps) => {
  if (read === undefined) {
    return (
      <div
        aria-busy
        aria-label="Loading the pull request"
        className="flex flex-col gap-3"
      >
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-24" />
      </div>
    )
  }

  if (read === null) {
    return (
      <p className="text-sm text-muted-foreground">
        This host reads no pull request: none of its integrations brings them.
      </p>
    )
  }

  if ('failure' in read) {
    return (
      <p role="alert" data-status="failed" className="text-sm text-status">
        The pull request did not load: {read.failure}
      </p>
    )
  }

  if (read.pullRequest === null) {
    return (
      <p className="text-sm text-muted-foreground">
        The pull request {url} is no longer there.
      </p>
    )
  }

  return (
    <PullRequestArticle
      pullRequest={read.pullRequest}
      repository={repository}
      diff={diff}
    />
  )
}

type NoPullRequestNoteProps = {
  branch: string | undefined
}

export const NoPullRequestNote = ({ branch }: NoPullRequestNoteProps) => {
  return (
    <p className="text-sm text-muted-foreground">
      {branch === undefined
        ? 'No pull request yet: the worker opens one once its change is ready.'
        : `No pull request yet: the worker opens one from ${branch} once its change is ready.`}
    </p>
  )
}
