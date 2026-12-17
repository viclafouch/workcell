import type { ConsoleContext, IntegrationMarks } from './console-context.ts'

export const integrationMarksOf = ({
  tracker,
  pullRequests
}: Pick<ConsoleContext, 'tracker' | 'pullRequests'>): IntegrationMarks => {
  return {
    tracker: tracker?.mark ?? null,
    pullRequests: pullRequests?.mark ?? null
  }
}
