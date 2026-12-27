import { z } from 'zod'
import type { TokenUsage } from '@tanstack/ai'
import type { SessionUsage } from '@tanstack/ai-harness'
import type { UsagePluginOptions } from './budget.ts'
import type { BudgetLimits } from './limits.ts'

export const BUDGET_PLUGIN = 'workcell/worker-budget'

export type ModelPricing = {
  requirePrices: (modelIds: readonly string[]) => void
  costOfCall: (modelId: string, usage: TokenUsage) => number
  longPromptExtra: (modelId: string, usage: TokenUsage) => number
  costOfUsage: (usage: SessionUsage) => number
  modelCost: NonNullable<UsagePluginOptions['model']>
}

export type TaskBudget = {
  pricing: Pick<ModelPricing, 'costOfUsage'>
  defaultLimits: BudgetLimits
}

export type TaskSpending = {
  usage: SessionUsage
  plugins: Record<string, unknown>
}

const budgetStateSchema = z.object({
  spentAtLastAnswerUsd: z.number(),
  summaryUsd: z.number(),
  summaryCalls: z.number(),
  longPromptUsd: z.number().optional(),
  capUsd: z.number().optional()
})

type BudgetState = z.infer<typeof budgetStateSchema>

export const NOTHING_SPENT: BudgetState = {
  spentAtLastAnswerUsd: 0,
  summaryUsd: 0,
  summaryCalls: 0
}

function budgetStateOf(plugins: Record<string, unknown>) {
  return budgetStateSchema.safeParse(plugins[BUDGET_PLUGIN]).data
}

export function capUsdOf(
  plugins: Record<string, unknown>,
  limits: BudgetLimits
) {
  const state = budgetStateOf(plugins)

  return state?.capUsd ?? (state?.spentAtLastAnswerUsd ?? 0) + limits.maxCostUsd
}

export function savedUsdOf({ summaryUsd, longPromptUsd = 0 }: BudgetState) {
  return summaryUsd + longPromptUsd
}

export function spentUsdOf(
  pricing: Pick<ModelPricing, 'costOfUsage'>,
  { usage, plugins }: TaskSpending
) {
  return (
    pricing.costOfUsage(usage) +
    savedUsdOf(budgetStateOf(plugins) ?? NOTHING_SPENT)
  )
}
