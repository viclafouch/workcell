import type { PullRequestDetails } from '#/pull-requests/pull-request.ts'
import type { TicketDetails } from '#/tracker/ticket.ts'

export const TEST_TICKET: TicketDetails = {
  key: 'TASK-7',
  title: 'Fix the login redirect',
  url: 'https://tracker.example/TASK-7',
  state: { name: 'In Progress', category: 'open' },
  labels: [{ name: 'bug' }],
  assignees: [{ name: 'Ada' }],
  description: 'The sign-in page drops the requested path.'
}

export const TEST_PULL_REQUEST: PullRequestDetails = {
  key: '#7',
  title: 'Keep the requested path through sign-in',
  url: 'https://example.com/acme/app/pull/7',
  description: 'Sends the visitor back to the page they asked for.',
  state: 'open',
  assignees: [],
  labels: [],
  reviewers: [],
  base: 'main',
  head: 'task-7-fix',
  headCommit: 'a1b2c3d',
  commitCount: 2,
  commentCount: 0,
  updatedAt: '2026-12-17T09:00:00Z',
  additions: 12,
  deletions: 3,
  checks: [
    { name: 'lint', state: 'failure' },
    { name: 'unit tests', state: 'success' }
  ],
  checkCounts: {
    pending: 0,
    success: 1,
    failure: 1,
    cancelled: 0,
    skipped: 0,
    neutral: 0
  },
  files: [
    {
      path: 'src/auth/redirect.ts',
      status: 'modified',
      additions: 12,
      deletions: 3
    }
  ],
  fileCount: 1
}
