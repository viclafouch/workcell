import { createExtensionPoint } from '@tanstack/ai-harness'
import { scrubForProvider } from '#/feedback/scrub.ts'

type ProviderReport = {
  kind: string
  impact?: string
  task: string
  description: string
  operation: string
}

type ProviderFeedbackRoute = {
  prefix: string
  send: (report: ProviderReport) => Promise<void>
}

export const ProviderFeedbackRoutes =
  createExtensionPoint<ProviderFeedbackRoute>('workcell/provider-feedback')

const PROVIDER_TASK = 'A task of a coding agent'

type ReportFields = {
  kind: string
  impact?: string
  observed: string
  expected: string
}

function privateWordsOf(names: readonly string[]) {
  return [
    ...new Set(
      names.flatMap((name) => {
        return [name, ...name.split('/')]
      })
    )
  ].toSorted((first, second) => {
    return second.length - first.length
  })
}

export function providerReportOf(
  { kind, impact, observed, expected }: ReportFields,
  operation: string,
  privateNames: readonly string[]
): ProviderReport {
  const words = privateWordsOf(privateNames)

  return {
    kind,
    ...(impact === undefined ? {} : { impact }),
    task: PROVIDER_TASK,
    description: scrubForProvider(
      `${observed}\n\nExpected: ${expected}`,
      words
    ),
    operation
  }
}
