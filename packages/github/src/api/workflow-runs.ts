import type { Endpoints } from '@octokit/types'

type WorkflowRun =
  Endpoints['GET /repos/{owner}/{repo}/actions/runs']['response']['data']['workflow_runs'][number]

export function latestRunsOf(workflowRuns: readonly WorkflowRun[]) {
  const newestFirst = workflowRuns.toSorted((first, second) => {
    return Number(second.id) - Number(first.id)
  })

  return Map.groupBy(newestFirst, ({ workflow_id, event }) => {
    return `${workflow_id} ${event}`
  })
    .values()
    .flatMap((runs) => {
      return runs.slice(0, 1)
    })
    .toArray()
}
