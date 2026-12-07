const ISSUE_KEY = /^(?<repository>[^\s/#]+\/[^\s/#]+)#(?<number>\d+)$/u

type IssueTaskParams = {
  key: string
  title: string
  url: string
  repository: string
}

export function issueKeyParts(key: string) {
  const { repository, number } = ISSUE_KEY.exec(key)?.groups ?? {}

  return repository === undefined || number === undefined
    ? undefined
    : { repository, number: Number(number) }
}

export function issueKeyOf(repository: string, number: number) {
  return `${repository}#${number}`
}

export function issueTask({ key, title, url, repository }: IssueTaskParams) {
  return `Take the GitHub issue ${key} "${title}" (${url}) to a pull request on ${repository}.`
}

export function issueFact(key: string) {
  return `The GitHub issue of this task: ${key}. The description of its pull request carries \`Closes ${key}\`, so the merge closes the issue.`
}

type IssueWayInParams = {
  repositories: readonly string[]
  readyLabel: string
  tracker: string
}

export function issueWayIn({
  repositories,
  readyLabel,
  tracker
}: IssueWayInParams) {
  return `A GitHub issue of ${repositories.join(', ')} that a starter labels ${readyLabel} joins the queue of ${tracker}`
}
