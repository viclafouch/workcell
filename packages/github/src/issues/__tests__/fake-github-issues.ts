import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import type { EntrySkill, IntakeWorkers } from '@workcell/core'
import { openIntakeWorkers, recordIntakeLines } from '@workcell/core/testing'
import { testOctokit } from '#/api/__tests__/test-octokit.ts'
import { createIssueIntake } from '#/issues/issue-intake.ts'

const READY_LABEL = 'agent-ready'

const STARTER = 'ada'

const REPOSITORIES = ['acme/app', 'acme/site']

const READY_LABEL_COLOR = '0e8a16'

type FakeIssue = {
  repository: string
  number: number
  title?: string
  body?: string | null
  state?: 'open' | 'closed'
  labels?: readonly string[]
  labelledBy?: readonly string[]
  assignees?: readonly string[]
  isPullRequest?: boolean
  createdAt?: string
}

type FakeGithub = { issues: FakeIssue[]; requests: string[] }

export const fakeGithub: FakeGithub = { issues: [], requests: [] }

export function resetFakeGithub() {
  fakeGithub.issues = []
  fakeGithub.requests = []
}

export function nodeIdOf(repository: string, number: number) {
  return `I_${repository}#${number}`
}

function labelsOf({ labels = [READY_LABEL] }: FakeIssue) {
  return labels.map((name) => {
    return { name, color: READY_LABEL_COLOR }
  })
}

function issueJson(issue: FakeIssue) {
  const { repository, number, assignees = [] } = issue

  return {
    node_id: nodeIdOf(repository, number),
    number,
    title: issue.title ?? 'Fix the login',
    body:
      issue.body === undefined ? 'The login button does nothing.' : issue.body,
    state: issue.state ?? 'open',
    html_url: `https://github.com/${repository}/issues/${number}`,
    created_at: issue.createdAt ?? '2026-11-01T09:00:00Z',
    labels: labelsOf(issue),
    assignees: assignees.map((login) => {
      return { login, avatar_url: `https://avatars/${login}` }
    }),
    ...(issue.isPullRequest === true
      ? {
          pull_request: {
            url: `https://api.github.com/repos/${repository}/pulls/${number}`
          }
        }
      : {})
  }
}

function findIssue(repository: string, number: number) {
  return fakeGithub.issues.find((issue) => {
    return issue.repository === repository && issue.number === number
  })
}

export const network = setupServer(
  http.get(
    'https://api.github.com/repos/:owner/:repo/issues',
    ({ params, request }) => {
      const repository = `${String(params.owner)}/${String(params.repo)}`
      const url = new URL(request.url)
      fakeGithub.requests.push(`list ${repository}`)
      const label = url.searchParams.get('labels')
      const issues = fakeGithub.issues.filter((issue) => {
        return (
          issue.repository === repository &&
          (issue.state ?? 'open') === 'open' &&
          labelsOf(issue).some(({ name }) => {
            return name === label
          })
        )
      })

      return HttpResponse.json(issues.map(issueJson))
    }
  ),
  http.get(
    'https://api.github.com/repos/:owner/:repo/issues/:number',
    ({ params }) => {
      const repository = `${String(params.owner)}/${String(params.repo)}`
      fakeGithub.requests.push(`issue ${repository}#${String(params.number)}`)
      const issue = findIssue(repository, Number(params.number))

      return issue === undefined
        ? HttpResponse.json({ message: 'Not Found' }, { status: 404 })
        : HttpResponse.json(issueJson(issue))
    }
  ),
  http.get(
    'https://api.github.com/repos/:owner/:repo/issues/:number/events',
    ({ params }) => {
      const repository = `${String(params.owner)}/${String(params.repo)}`
      const issue = findIssue(repository, Number(params.number))
      const labelledBy = issue?.labelledBy ?? [STARTER]

      return HttpResponse.json([
        {
          event: 'labeled',
          actor: { login: 'someone' },
          label: { name: 'bug' }
        },
        ...labelledBy.map((login) => {
          return {
            event: 'labeled',
            actor: { login },
            label: { name: READY_LABEL }
          }
        })
      ])
    }
  )
)

export function failingWorkers(message: string): IntakeWorkers {
  return {
    ...openIntakeWorkers().workers,
    startWorker: async () => {
      throw new Error(message)
    }
  }
}

export function openIntake(
  workers: IntakeWorkers,
  { entrySkill }: { entrySkill?: EntrySkill } = {}
) {
  const { lines, logger } = recordIntakeLines()
  const intake = createIssueIntake({
    octokit: testOctokit('github_intake_test_token'),
    repositories: REPOSITORIES,
    readyLabel: READY_LABEL,
    starters: [STARTER],
    workers,
    pollIntervalMs: 60_000,
    entrySkill,
    logger
  })

  return { intake, lines }
}
