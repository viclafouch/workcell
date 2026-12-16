import { AsyncQueuer } from '@tanstack/pacer'
import type { DeliverFeedback, FeedbackReport } from '@workcell/core'
import {
  splitRepository,
  undefinedOnStatus,
  type GithubOctokit
} from '#/api/github-octokit.ts'
import {
  feedbackIssueBody,
  feedbackIssueTitle,
  feedbackLabelsOf,
  fingerprintLabelOf,
  type FeedbackLabel
} from '#/prompts/feedback.ts'

const LABEL_EXISTS_STATUS = 422

type GithubFeedbackIssuesParams = {
  octokit: GithubOctokit
  repository: string
  labels?: readonly FeedbackLabel[]
}

export function githubFeedbackIssues({
  octokit,
  repository,
  labels = []
}: GithubFeedbackIssuesParams): DeliverFeedback {
  const { owner, repo } = splitRepository(repository)
  const colouredLabels = new Set<string>()

  const colour = async (
    { name, color, description }: FeedbackLabel,
    signal: AbortSignal
  ) => {
    const created = await undefinedOnStatus(
      LABEL_EXISTS_STATUS,
      octokit.request('POST /repos/{owner}/{repo}/labels', {
        owner,
        repo,
        name,
        color,
        description,
        request: { signal }
      })
    )

    if (created === undefined) {
      await octokit.request('PATCH /repos/{owner}/{repo}/labels/{name}', {
        owner,
        repo,
        name,
        color,
        description,
        request: { signal }
      })
    }

    colouredLabels.add(name)
  }

  const queues = new Map<string, AsyncQueuer<() => Promise<void>>>()

  const commentOnOpenIssue = async (
    report: FeedbackReport,
    signal: AbortSignal
  ) => {
    const { data: openIssues } = await octokit.request(
      'GET /repos/{owner}/{repo}/issues',
      {
        owner,
        repo,
        labels: fingerprintLabelOf(report).name,
        state: 'open',
        per_page: 1,
        request: { signal }
      }
    )
    const [openIssue] = openIssues

    if (openIssue === undefined) {
      return false
    }

    await octokit.request(
      'POST /repos/{owner}/{repo}/issues/{issue_number}/comments',
      {
        owner,
        repo,
        issue_number: openIssue.number,
        body: feedbackIssueBody(report),
        request: { signal, retries: 0 }
      }
    )

    return true
  }

  const openIssue = async (report: FeedbackReport, signal: AbortSignal) => {
    const reportLabels = [
      ...labels,
      ...feedbackLabelsOf(report),
      fingerprintLabelOf(report)
    ]
    const uncolouredLabels = reportLabels.filter(({ name }) => {
      return !colouredLabels.has(name)
    })

    for (const label of uncolouredLabels) {
      // oxlint-disable-next-line no-await-in-loop -- GitHub asks for its writes one at a time
      await colour(label, signal)
    }
    await octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner,
      repo,
      title: feedbackIssueTitle(report),
      body: feedbackIssueBody(report),
      labels: reportLabels.map(({ name }) => {
        return name
      }),
      request: { signal, retries: 0 }
    })
  }

  const fileReport = async (report: FeedbackReport, signal: AbortSignal) => {
    if (!(await commentOnOpenIssue(report, signal))) {
      await openIssue(report, signal)
    }
  }

  const queueOf = (fingerprint: string) => {
    return queues.getOrInsertComputed(fingerprint, () => {
      return new AsyncQueuer<() => Promise<void>>(
        async (file) => {
          await file()
        },
        { concurrency: 1 }
      )
    })
  }

  return async (report, { signal }) => {
    const filed = Promise.withResolvers<null>()
    queueOf(report.fingerprint).addItem(async () => {
      try {
        await fileReport(report, signal)
        filed.resolve(null)
      } catch (error) {
        filed.reject(error)
      }
    })
    await filed.promise
  }
}
