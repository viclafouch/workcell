import type { Endpoints } from '@octokit/types'
import {
  createTicketIntake,
  type EntrySkill,
  type IntakeLogger,
  type IntakeTicket,
  type IntakeWorkers,
  type Ticket
} from '@workcell/core'
import {
  splitRepository,
  undefinedOnStatus,
  type GithubOctokit
} from '#/api/github-octokit.ts'
import { issueKeyOf, issueKeyParts, issueTask } from '#/prompts/issues.ts'
import { GITHUB_MARK } from '#/pull-requests/github-mark.ts'

const TRACKER_NAME = 'GitHub'

const PAGE_SIZE = 100

const NOT_FOUND = 404

type IssueIntakeParams = {
  octokit: GithubOctokit
  repositories: readonly string[]
  readyLabel: string
  starters: readonly string[]
  workers: IntakeWorkers
  pollIntervalMs: number
  logger: IntakeLogger
  entrySkill?: EntrySkill
}

type ListedIssue =
  Endpoints['GET /repos/{owner}/{repo}/issues']['response']['data'][number]

type RepositoryIssue = { repository: string; issue: ListedIssue }

function ticketOf({ repository, issue }: RepositoryIssue): Ticket {
  return {
    key: issueKeyOf(repository, issue.number),
    title: issue.title,
    url: issue.html_url,
    state: {
      name: issue.state === 'open' ? 'Open' : 'Closed',
      category: issue.state === 'open' ? 'open' : 'closed'
    },
    labels: issue.labels.flatMap((label) => {
      if (typeof label === 'string') {
        return { name: label }
      }

      return label.name === undefined
        ? []
        : {
            name: label.name,
            color: label.color ? `#${label.color}` : undefined
          }
    }),
    assignees: (issue.assignees ?? []).map(({ login, avatar_url }) => {
      return { name: login, avatarUrl: avatar_url }
    })
  }
}

export function createIssueIntake({
  octokit,
  repositories,
  readyLabel,
  starters,
  workers,
  pollIntervalMs,
  logger,
  entrySkill
}: IssueIntakeParams) {
  const labelledIssues = async (repository: string) => {
    const issues = await octokit.paginate('GET /repos/{owner}/{repo}/issues', {
      ...splitRepository(repository),
      labels: readyLabel,
      state: 'open',
      sort: 'created',
      direction: 'asc',
      per_page: PAGE_SIZE
    })

    return issues.flatMap((issue): RepositoryIssue[] => {
      return issue.pull_request === undefined ? [{ repository, issue }] : []
    })
  }

  const starterOf = (login: string) => {
    return starters.find((starter) => {
      return starter.toLowerCase() === login.toLowerCase()
    })
  }

  const labellerOf = async ({ repository, issue }: RepositoryIssue) => {
    const events = await octokit.paginate(
      'GET /repos/{owner}/{repo}/issues/{issue_number}/events',
      {
        ...splitRepository(repository),
        issue_number: issue.number,
        per_page: PAGE_SIZE
      }
    )

    return events.findLast((event) => {
      return (
        event.event === 'labeled' &&
        'label' in event &&
        event.label.name === readyLabel
      )
    })?.actor?.login
  }

  const intakeTicketOf = async (
    repositoryIssue: RepositoryIssue
  ): Promise<IntakeTicket> => {
    const ticket = ticketOf(repositoryIssue)
    const { repository, issue } = repositoryIssue
    const labeller = await labellerOf(repositoryIssue)
    const starter = labeller === undefined ? undefined : starterOf(labeller)
    const fields = { inputId: issue.node_id, ticket }

    if (starter === undefined) {
      return {
        ...fields,
        blocker: `${labeller ?? 'GitHub names no one who'} added the label ${readyLabel}, and only a starter can hand an issue over: ${starters.join(', ')}.`
      }
    }

    return {
      ...fields,
      start: {
        task: {
          starter: { id: starter },
          repository,
          task: issueTask({ ...ticket, repository }),
          subject: ticket.key
        }
      }
    }
  }

  const readTickets = async () => {
    const issues = await Promise.all(repositories.map(labelledIssues))
    const oldestFirst = issues.flat().toSorted((first, second) => {
      return (
        Date.parse(first.issue.created_at) - Date.parse(second.issue.created_at)
      )
    })

    return Promise.all(oldestFirst.map(intakeTicketOf))
  }

  const readTicket = async (key: string) => {
    const parts = issueKeyParts(key)

    if (parts === undefined || !repositories.includes(parts.repository)) {
      return null
    }

    const { repository, number } = parts

    const answer = await undefinedOnStatus(
      NOT_FOUND,
      octokit.request('GET /repos/{owner}/{repo}/issues/{issue_number}', {
        ...splitRepository(repository),
        issue_number: number
      })
    )

    if (answer === undefined || answer.data.pull_request !== undefined) {
      return null
    }

    return {
      ...ticketOf({ repository, issue: answer.data }),
      description: answer.data.body ?? ''
    }
  }

  return createTicketIntake({
    source: {
      name: TRACKER_NAME,
      mark: GITHUB_MARK,
      readTickets,
      readTicket
    },
    workers,
    pollIntervalMs,
    logger,
    entrySkill
  })
}
