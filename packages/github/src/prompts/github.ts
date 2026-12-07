import { githubTool } from '#/plugins/github-tool-name.ts'

export const PULL_REQUEST_CREATION_DENIAL = `Open the pull request with ${githubTool('create_pull_request')}, then set its labels and its assignees with ${githubTool('issue_write')}.`

const REVIEW_THREAD_TOOLS = {
  read: `${githubTool('pull_request_read')} with the method get_review_comments`,
  reply: githubTool('add_reply_to_pull_request_comment'),
  resolve: `${githubTool('pull_request_review_write')} with the method resolve_thread`
}

export function reviewThreadSteer(comment: string) {
  return `Read the thread with ${REVIEW_THREAD_TOOLS.read}. Push a fix, or keep the code with a reason. Reply on the thread with ${REVIEW_THREAD_TOOLS.reply}, then resolve it with ${REVIEW_THREAD_TOOLS.resolve}. ${comment}`
}

export function openPullRequestRefusal(pullRequest: string) {
  return `The pull request ${pullRequest} is still open, so the task goes on. End your turn: what happens next on the pull request reaches you as a new message. To give up the task, close the pull request first.`
}

export const MERGE_GATE_REFUSAL =
  'A worker never merges: the host merges the pull request once it is ready, or a person does. End your turn: the merge reaches you on its own.'

export function pullRequestFact(pullRequest: string) {
  return `The pull request of this task: ${pullRequest}.`
}

export type EndedPullRequest = {
  pullRequestUrl: string
  subject: string | undefined
}

type RedRoundCap = {
  pullRequestUrl: string
  rounds: number
}

type MergeRefusal = EndedPullRequest & {
  cause: string
  starterId: string | undefined
}

type ReadyForAGo = {
  pullRequestUrl: string
  starterId: string | undefined
}

type ApprovalWait = {
  pullRequestUrl: string
  reviewers: readonly string[]
}

type PersonCheck = {
  pullRequestUrl: string
  check: string
  checkUrl: string | null
}

export type PullRequestLines = {
  merged: (end: EndedPullRequest) => string
  closed: (end: EndedPullRequest) => string
  mergeRefused: (refusal: MergeRefusal) => string
  readyForAGo: (ready: ReadyForAGo) => string
  approvalWait: (wait: ApprovalWait) => string
  personCheck: (failure: PersonCheck) => string
  redRoundCap: (cap: RedRoundCap) => string
  mergeQueueEntry: (pullRequestUrl: string) => string
}

function subjectLines(subject: string | undefined) {
  return subject === undefined ? [] : [`Subject: ${subject}`]
}

export const PULL_REQUEST_LINES: PullRequestLines = {
  merged: ({ pullRequestUrl, subject }) => {
    return [`Merged: ${pullRequestUrl}`, ...subjectLines(subject)].join('\n')
  },
  closed: ({ pullRequestUrl, subject }) => {
    return [
      `Closed unmerged: ${pullRequestUrl}`,
      ...subjectLines(subject)
    ].join('\n')
  },
  mergeRefused: ({ pullRequestUrl, subject, cause, starterId }) => {
    const mention = starterId === undefined ? [] : [`@${starterId}`]

    return [
      [
        ...mention,
        `GitHub refused the merge of ${pullRequestUrl}: ${cause}`
      ].join(' '),
      ...subjectLines(subject)
    ].join('\n')
  },
  readyForAGo: ({ pullRequestUrl, starterId }) => {
    const mention = starterId === undefined ? [] : [`@${starterId}`]

    return [
      ...mention,
      `Ready to merge, it waits for your go: ${pullRequestUrl}`
    ].join(' ')
  },
  approvalWait: ({ pullRequestUrl, reviewers }) => {
    const whose =
      reviewers.length === 0
        ? 'an approval'
        : `the approval of ${reviewers.join(', ')}`

    return `Checks green, waiting for ${whose}: ${pullRequestUrl}`
  },
  personCheck: ({ pullRequestUrl, check, checkUrl }) => {
    return `${check} failed on ${pullRequestUrl}, a person clears it: ${checkUrl ?? 'no link'}`
  },
  redRoundCap: ({ pullRequestUrl, rounds }) => {
    return `Checks failed ${rounds} times on ${pullRequestUrl}: I stop fixing them until a person tells me to go on.`
  },
  mergeQueueEntry: (pullRequestUrl) => {
    return `In the merge queue: ${pullRequestUrl}`
  }
}
