import type { PullRequestDetails } from '@workcell/core'
import type { Board } from '#/server/board-read.ts'
import type { WorkerPanel } from '#/server/worker-panel.ts'

const MINUTE_MS = 60_000

const NOW = Date.now()

const STARTED_AGO_MINUTES = 42

const STARTED_AGO_MS = STARTED_AGO_MINUTES * MINUTE_MS

const DONE_STARTED_AGO_MINUTES = 200

const DONE_STARTED_AGO_MS = DONE_STARTED_AGO_MINUTES * MINUTE_MS

const DONE_TOOK_MINUTES = 20

const DONE_TOOK_MS = DONE_TOOK_MINUTES * MINUTE_MS

const DONE_ENDED_AGO_MS = DONE_STARTED_AGO_MS - DONE_TOOK_MS

const PULL_REQUEST: PullRequestDetails = {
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

const RUNNING_PANEL: WorkerPanel = {
  worker: {
    threadId: 'worker-alpha',
    name: 'Alpha',
    repository: 'acme/app',
    topic: 'TASK-7',
    subject: 'TASK-7',
    startedAt: NOW - STARTED_AGO_MS,
    phase: 'tool',
    command: 'pnpm test',
    turnUsd: 0.4,
    spentUsd: 1.5,
    budgetUsd: 5,
    branch: 'task-7-fix',
    pullRequest: 'https://example.com/acme/app/pull/7',
    waits: [],
    interventions: [],
    chatThreadUrl: null,
    repositoryUrl: 'https://example.com/acme/app',
    branchUrl: undefined,
    traceUrl: undefined
  },
  ticket: {
    tracker: 'Tracker',
    ticket: {
      key: 'TASK-7',
      title: 'Fix the login redirect',
      url: 'https://tracker.example/TASK-7',
      state: { name: 'In Progress', category: 'open' },
      labels: [{ name: 'bug' }],
      assignees: [{ name: 'Ada' }],
      description: 'The sign-in page drops the requested path.'
    }
  },
  pullRequest: { pullRequest: PULL_REQUEST },
  marks: { tracker: null, pullRequests: null }
}

const resultOf = (structuredContent: WorkerPanel | Board) => {
  return {
    content: [{ type: 'text' as const, text: 'The facts, as text.' }],
    structuredContent
  }
}

export const RUNNING_RESULT = resultOf(RUNNING_PANEL)

export const SPENT_MORE_RESULT = resultOf({
  ...RUNNING_PANEL,
  worker: { ...RUNNING_PANEL.worker, spentUsd: 2.25 }
})

const BOARD: Board = {
  capacity: 2,
  finishedDays: 7,
  inProgress: [
    {
      worker: RUNNING_PANEL.worker,
      ticket: {
        key: 'TASK-7',
        title: 'Fix the login redirect',
        url: 'https://tracker.example/TASK-7',
        state: { name: 'In Progress', category: 'open' },
        labels: [],
        assignees: [],
        description: ''
      },
      pullRequest: PULL_REQUEST
    }
  ],
  queue: {
    tracker: 'Tracker',
    tickets: [
      {
        key: 'TASK-9',
        title: 'Add a dark theme',
        url: 'https://tracker.example/TASK-9',
        state: { name: 'Todo', category: 'open' },
        labels: [],
        assignees: []
      },
      {
        key: 'TASK-8',
        title: 'Rename the settings page',
        url: 'https://tracker.example/TASK-8',
        state: { name: 'Todo', category: 'open' },
        labels: [],
        assignees: [],
        blocker: 'No repository label.'
      }
    ]
  },
  done: [
    {
      worker: {
        ...RUNNING_PANEL.worker,
        threadId: 'worker-bravo',
        name: 'Bravo',
        topic: 'TASK-5',
        subject: 'TASK-5',
        phase: 'finished',
        spentUsd: 0.8,
        pullRequest: undefined,
        startedAt: NOW - DONE_STARTED_AGO_MS,
        outcome: { value: 'success', changedAt: NOW - DONE_ENDED_AGO_MS }
      },
      ticket: null,
      pullRequest: null
    }
  ],
  doneTotals: { count: 1, spentUsd: 0.8 },
  marks: { tracker: null, pullRequests: null },
  chatMarks: [],
  workerIdentities: []
}

export const BOARD_RESULT = resultOf(BOARD)
