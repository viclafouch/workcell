import type { ApprovedPullRequest } from '@workcell/core'

type PullRequestLine = { url: string; author: string }

type SortedLine = PullRequestLine & {
  summary: string
  focus: string
  neverBlindPaths: readonly string[]
  repeated?: Pick<ApprovedPullRequest, 'url' | 'approver'>
}

export type ReviewRelayLines = {
  blind: (line: SortedLine) => string
  review: (line: SortedLine & { mentions: string }) => string
  notNeeded: (line: PullRequestLine) => string
  unread: (url: string) => string
  openMessage: string
  approve: string
  approved: (approver: string) => string
  moved: string
  settled: string
  notApprover: string
  approvalFailed: string
}

function repeatedLine(repeated: SortedLine['repeated']) {
  return repeated === undefined
    ? ''
    : `\nLike ${repeated.url}, approved by ${repeated.approver}.`
}

function alwaysReadLine(paths: readonly string[]) {
  return paths.length === 0
    ? ''
    : `\nChanges files your team always reads: ${paths.join(', ')}.`
}

export const REVIEW_RELAY_LINES: ReviewRelayLines = {
  blind: ({ url, author, summary, focus, repeated }) => {
    return `Blind approval: ${url} by ${author}\n${summary}${repeatedLine(repeated)}\n${focus}`
  },
  review: ({
    url,
    author,
    summary,
    focus,
    repeated,
    neverBlindPaths,
    mentions
  }) => {
    return `Review: ${url} by ${author} ${mentions}\n${summary}${repeatedLine(repeated)}${alwaysReadLine(neverBlindPaths)}\n${focus}`
  },
  notNeeded: ({ url, author }) => {
    return `Nothing to do: ${url} by ${author} waits for no approval of the team.`
  },
  unread: (url) => {
    return `I could not read ${url}. Someone wrote about it: have a look.`
  },
  openMessage: 'Message',
  approve: 'Approve',
  approved: (approver) => {
    return `Approved by ${approver}.`
  },
  moved: 'A new commit landed since this brief: read it on the pull request.',
  settled: 'This pull request waits for no approval of the team any more.',
  notApprover: 'This button approves with the account of someone else.',
  approvalFailed:
    'The approval did not go through. Approve on the pull request.'
}
