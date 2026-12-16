import { ExternalLinkIcon } from 'lucide-react'
import type { PullRequestCheck, PullRequestCheckCounts } from '@workcell/core'
import {
  CHECK_ORDER,
  CHECK_STATUSES,
  checkCountLineOf,
  checkTotalOf
} from '#/constants/pull-request-status.ts'
import { formatCount } from '#/lib/count-words.ts'

const unlistedLine = (unlisted: number) => {
  return unlisted === 1
    ? '1 more check shows on the page of the pull request only.'
    : `${formatCount(unlisted)} more checks show on the page of the pull request only.`
}

type PullRequestChecksProps = {
  checks: readonly PullRequestCheck[]
  counts: PullRequestCheckCounts
}

export const PullRequestChecks = ({
  checks,
  counts
}: PullRequestChecksProps) => {
  const unlisted = checkTotalOf(counts) - checks.length
  const sorted = checks.toSorted((left, right) => {
    return CHECK_ORDER.indexOf(left.state) - CHECK_ORDER.indexOf(right.state)
  })

  return (
    <div className="flex flex-col gap-3">
      {checkTotalOf(counts) === 0 ? (
        <p className="text-sm text-muted-foreground">
          No check reports on this pull request.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          {checkCountLineOf(counts)}
        </p>
      )}
      {checks.length === 0 ? null : (
        <ul aria-label="Checks" className="flex flex-col">
          {sorted.map(({ name, state, url, description }) => {
            const { signal, label, icon: Icon } = CHECK_STATUSES[state]

            return (
              <li
                key={`${name}-${url ?? ''}`}
                className="flex min-w-0 items-start gap-2.5 border-b py-2 text-sm last:border-b-0"
              >
                <Icon
                  aria-hidden
                  data-signal={signal}
                  className="mt-0.5 size-4 shrink-0 text-signal"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  {url === undefined ? (
                    <span dir="auto" className="break-words">
                      {name}
                    </span>
                  ) : (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      dir="auto"
                      className="break-words underline-offset-4 hover:underline"
                    >
                      {name}
                      <ExternalLinkIcon
                        aria-hidden
                        className="ml-1 inline size-3 text-muted-foreground"
                      />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  )}
                  {description === undefined ? null : (
                    <span
                      dir="auto"
                      className="text-label text-muted-foreground"
                    >
                      {description}
                    </span>
                  )}
                </span>
                <span
                  data-signal={signal}
                  className="shrink-0 text-label text-signal"
                >
                  {label}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {unlisted > 0 ? (
        <p className="text-sm text-muted-foreground">
          {unlistedLine(unlisted)}
        </p>
      ) : null}
    </div>
  )
}
