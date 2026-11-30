import type { Intervention, WorkerView } from '@workcell/core'
import type { Outcome } from '#/constants/worker-status.ts'
import type { FixtureDataset } from './fixture-datasets.ts'

type InterventionKind = Intervention['kind']

type HistoryTask = {
  name: string
  topic: string
  model?: string
  ago: Temporal.DurationLike
  took: Temporal.DurationLike
  outcome: Outcome
  cause?: string
  hasPullRequest: boolean
  spentUsd: number
  interventions: readonly InterventionKind[]
}

const SMALL_MODEL = 'model-small'

const LARGE_MODEL = 'model-large'

const BUDGET_CAUSE = 'The budget ran out.'

const DEMO_TASKS: readonly HistoryTask[] = [
  {
    name: 'Alpha',
    topic: 'Move the settings page to the new form fields',
    model: SMALL_MODEL,
    ago: { hours: 5 },
    took: { hours: 2 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 1.2,
    interventions: []
  },
  {
    name: 'Bravo',
    topic: 'Fix the date picker on Safari',
    model: LARGE_MODEL,
    ago: { days: 2 },
    took: { hours: 9 },
    outcome: 'flawed',
    hasPullRequest: true,
    spentUsd: 4.8,
    interventions: ['message', 'commit']
  },
  {
    name: 'Charlie',
    topic: 'Drop the legacy analytics script',
    model: SMALL_MODEL,
    ago: { days: 3 },
    took: { minutes: 40 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 0.6,
    interventions: []
  },
  {
    name: 'Delta',
    topic: 'Add an empty state to the invoices list',
    model: SMALL_MODEL,
    ago: { days: 4 },
    took: { hours: 3 },
    outcome: 'blocked',
    cause: BUDGET_CAUSE,
    hasPullRequest: false,
    spentUsd: 5,
    interventions: ['budget']
  },
  {
    name: 'Echo',
    topic: 'Bump the router to its latest release',
    model: SMALL_MODEL,
    ago: { days: 6 },
    took: { hours: 1 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 0.9,
    interventions: ['answer']
  },
  {
    name: 'Foxtrot',
    topic: 'Rename the billing hooks after the new API',
    model: LARGE_MODEL,
    ago: { days: 9 },
    took: { hours: 14 },
    outcome: 'flawed',
    hasPullRequest: true,
    spentUsd: 3.4,
    interventions: ['message']
  },
  {
    name: 'Alpha',
    topic: 'Keep the cart coupon through sign-in',
    model: SMALL_MODEL,
    ago: { days: 11 },
    took: { hours: 4 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 2.1,
    interventions: []
  },
  {
    name: 'Bravo',
    topic: 'Migrate the toasts to the shared component',
    model: SMALL_MODEL,
    ago: { days: 13 },
    took: { hours: 6 },
    outcome: 'manual',
    hasPullRequest: false,
    spentUsd: 2.7,
    interventions: ['takeover', 'commit', 'merge']
  },
  {
    name: 'Charlie',
    topic: 'Lazy load the charts of the reports page',
    model: LARGE_MODEL,
    ago: { days: 16 },
    took: { hours: 2 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 3.9,
    interventions: []
  },
  {
    name: 'Delta',
    topic: 'Write the missing tests of the auth flow',
    model: SMALL_MODEL,
    ago: { days: 19 },
    took: { hours: 5 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 1.7,
    interventions: ['answer']
  },
  {
    name: 'Echo',
    topic: 'Translate the onboarding emails',
    model: SMALL_MODEL,
    ago: { days: 24 },
    took: { hours: 1 },
    outcome: 'blocked',
    cause: 'Nobody named the target language.',
    hasPullRequest: false,
    spentUsd: 0.4,
    interventions: ['answer', 'stop']
  },
  {
    name: 'Foxtrot',
    topic: 'Remove the unused feature flags',
    model: SMALL_MODEL,
    ago: { days: 27 },
    took: { hours: 3 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 1.1,
    interventions: []
  },
  {
    name: 'Alpha',
    topic: 'Cache the search results of the catalog',
    ago: { days: 41 },
    took: { hours: 7 },
    outcome: 'flawed',
    hasPullRequest: true,
    spentUsd: 2.6,
    interventions: ['message', 'message']
  },
  {
    name: 'Bravo',
    topic: 'Split the checkout page into steps',
    ago: { days: 63 },
    took: { days: 1 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 3.1,
    interventions: []
  }
]

const WORST_CAUSE =
  'The sandbox failed to start: the image registry answered 503 Service Unavailable three times in a row, then the token of the registry expired before the fourth try.'

const LONG_TOPIC =
  'Keep the cart coupon, the delivery slot and the gift message through sign-in, SSO and two-factor authentication on every storefront, including the B2B portal and the kiosk mode of the physical stores in Germany, Austria and Switzerland'

const OVERPLOTTED_TASKS = 18

const RUNAWAY_INTERVENTIONS = 27

const WORST_TASKS: readonly HistoryTask[] = [
  {
    name: 'Bartholomew',
    topic: LONG_TOPIC,
    model: LARGE_MODEL,
    ago: { days: 3 },
    took: { days: 19 },
    outcome: 'manual',
    hasPullRequest: true,
    spentUsd: 1284.37,
    interventions: Array.from({ length: RUNAWAY_INTERVENTIONS }, () => {
      return 'message' as const
    })
  },
  {
    name: 'Aleksandra-Wiśniewska-Kowalczyk',
    topic:
      'aleksandra/PLATFORM-128734-keep-cart-coupon-and-delivery-slot-through-sign-in-sso-and-two-factor',
    model: 'provider/region.model-large-20261101-v1:0',
    ago: { days: 1 },
    took: { seconds: 40 },
    outcome: 'blocked',
    cause: WORST_CAUSE,
    hasPullRequest: false,
    spentUsd: 0,
    interventions: []
  },
  {
    name: 'Jo',
    topic: 'J',
    model: 'accounts/acme/models/model-preview-0925',
    ago: { days: 2 },
    took: { hours: 30 },
    outcome: 'flawed',
    hasPullRequest: true,
    spentUsd: 8.12,
    interventions: ['message', 'commit', 'answer']
  },
  {
    name: 'R',
    topic: 'Benachrichtigungseinstellungsverwaltungsoberfläche überarbeiten',
    ago: { days: 5 },
    took: { hours: 2 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 0.004,
    interventions: []
  },
  {
    name: 'Ångström',
    topic: 'إصلاح صفحة تسجيل الدخول على الهاتف',
    model: SMALL_MODEL,
    ago: { days: 8 },
    took: { hours: 4 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 2.2,
    interventions: ['approval']
  },
  {
    name: 'Jo',
    topic: '🚀 Ship the new checkout 🎉🎉🎉',
    model: SMALL_MODEL,
    ago: { days: 12 },
    took: { hours: 1 },
    outcome: 'blocked',
    cause: WORST_CAUSE,
    hasPullRequest: false,
    spentUsd: 0,
    interventions: ['stop']
  },
  {
    name: 'Bartholomew',
    topic: 'Fix `<Select>` & `&amp;` escaping in **bold** labels',
    model: SMALL_MODEL,
    ago: { days: 20 },
    took: { hours: 3 },
    outcome: 'success',
    hasPullRequest: true,
    spentUsd: 1.5,
    interventions: []
  },
  ...Array.from({ length: OVERPLOTTED_TASKS }, (_, index): HistoryTask => {
    return {
      name: 'Jo',
      topic: `Sửa lỗi hiển thị tiếng Việt ${index + 1}`,
      model: SMALL_MODEL,
      ago: { days: index + 1 },
      took: { hours: 1 },
      outcome: 'blocked',
      cause: WORST_CAUSE,
      hasPullRequest: false,
      spentUsd: 0,
      interventions: []
    }
  })
]

const ONE_TASK: HistoryTask = {
  name: 'Jo',
  topic: 'J',
  model: SMALL_MODEL,
  ago: { days: 1 },
  took: { minutes: 42 },
  outcome: 'success',
  hasPullRequest: true,
  spentUsd: 0.42,
  interventions: []
}

const TASKS_OF = {
  demo: DEMO_TASKS,
  worst: WORST_TASKS,
  empty: [],
  one: [ONE_TASK]
} as const satisfies Record<FixtureDataset, readonly HistoryTask[]>

const viewOf = (task: HistoryTask, index: number): WorkerView => {
  const endedAt = Temporal.Now.instant().subtract(
    Temporal.Duration.from(task.ago).round({ largestUnit: 'hours' })
  )
  const startedAt = endedAt.subtract(
    Temporal.Duration.from(task.took).round({ largestUnit: 'hours' })
  )
  const span = endedAt.epochMilliseconds - startedAt.epochMilliseconds

  return {
    threadId: `history-${index}`,
    name: task.name,
    repository: 'acme/web',
    model: task.model,
    topic: task.topic,
    startedAt: startedAt.epochMilliseconds,
    lastActiveAt: endedAt.epochMilliseconds,
    phase: 'finished',
    spentUsd: task.spentUsd,
    pullRequest: task.hasPullRequest
      ? `https://github.com/acme/web/pull/history-${index}`
      : undefined,
    waits: [],
    outcome: {
      value: task.outcome,
      cause: task.cause,
      changedAt: endedAt.epochMilliseconds
    },
    interventions: task.interventions.map((kind, step) => {
      return {
        id: `history-${index}-${step}`,
        kind,
        at:
          startedAt.epochMilliseconds +
          ((step + 1) / (task.interventions.length + 1)) * span
      }
    })
  }
}

export const fixtureHistoryOf = (dataset: FixtureDataset, since: number) => {
  return TASKS_OF[dataset].map(viewOf).filter(({ outcome }) => {
    return (outcome?.changedAt ?? 0) >= since
  })
}
