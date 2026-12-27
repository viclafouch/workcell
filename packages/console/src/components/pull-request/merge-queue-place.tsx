import type { PullRequestMergeQueueEntry } from '@workcell/core'
import { useNow } from '#/hooks/use-now.ts'
import { formatOrdinal } from '#/lib/count-words.ts'
import { formatDateTime, formatMessageTime } from '#/lib/dates.ts'

type MergeQueuePlaceProps = {
  entry: Pick<PullRequestMergeQueueEntry, 'enqueuedAt' | 'position'>
}

export const MergeQueuePlace = ({
  entry: { enqueuedAt, position }
}: MergeQueuePlaceProps) => {
  const now = useNow()

  return (
    <>
      since{' '}
      <time dateTime={enqueuedAt} title={formatDateTime(enqueuedAt)}>
        {formatMessageTime(Date.parse(enqueuedAt), now)}
      </time>
      , <span className="tabular-nums">{formatOrdinal(position)}</span> in line
    </>
  )
}
