import { readFile } from 'node:fs/promises'
import { matchesGlob } from 'node:path/posix'
import { z } from 'zod'
import { chat, type AnyTextAdapter } from '@tanstack/ai'
import { AsyncRetryer } from '@tanstack/pacer'
import type { ModelPricing } from '#/budget/spending.ts'
import {
  REVIEW_SORTER_PROMPT,
  REVIEW_VERDICT_FIELDS,
  reviewRequestPrompt,
  type ShownPatch
} from '#/prompts/review-sorter.ts'
import {
  tracedCalls,
  workcellMeter,
  workcellTracer,
  type WorkerObservability
} from '#/telemetry/worker-telemetry.ts'
import type {
  ApprovedPullRequest,
  ReviewMessage,
  TeamPullRequest
} from './team-review.ts'

const MAX_PATCHES_LENGTH = 60_000

const MAX_APPROVED_LENGTH = 15_000

const ANSWER_ATTEMPTS = 3

const NONE = 'none'

const verdictSchema = z.object({
  isRequest: z.boolean().meta({ description: REVIEW_VERDICT_FIELDS.isRequest }),
  kind: z
    .enum(['blind', 'review'])
    .meta({ description: REVIEW_VERDICT_FIELDS.kind }),
  summary: z.string().meta({ description: REVIEW_VERDICT_FIELDS.summary }),
  focus: z.string().meta({ description: REVIEW_VERDICT_FIELDS.focus })
})

export type ReviewVerdict = z.infer<typeof verdictSchema> & {
  neverBlindPaths: string[]
  repeated?: ApprovedPullRequest
}

type SortParams = {
  threadId: string
  message: ReviewMessage
  pullRequest: TeamPullRequest
  approvedBefore: readonly ApprovedPullRequest[]
  threadOpening?: ReviewMessage
}

export type ReviewSorter = (params: SortParams) => Promise<ReviewVerdict>

type CreateReviewSorterParams = {
  adapter: AnyTextAdapter
  pricing: ModelPricing
  instructionFiles: readonly string[]
  neverBlind?: readonly string[]
  observability?: WorkerObservability
}

function lengthOf(patches: readonly ShownPatch[]) {
  return patches.reduce((total, { patch }) => {
    return total + patch.length
  }, 0)
}

function shownPatchesOf({ files }: Pick<TeamPullRequest, 'files'>) {
  const owned = files.filter(({ isOwned }) => {
    return isOwned
  })
  const patches = owned.flatMap(({ path, patch }) => {
    return patch === undefined ? [] : [{ path, patch }]
  })
  const isWhole =
    owned.length > 0 &&
    patches.length === owned.length &&
    lengthOf(patches) <= MAX_PATCHES_LENGTH
  const share = Math.floor(MAX_PATCHES_LENGTH / Math.max(patches.length, 1))

  return {
    isWhole,
    patches: isWhole
      ? patches
      : patches.map(({ path, patch }) => {
          return { path, patch: patch.slice(0, share) }
        })
  }
}

export function createReviewSorter({
  adapter,
  pricing,
  instructionFiles,
  neverBlind = [],
  observability
}: CreateReviewSorterParams): ReviewSorter {
  return async ({
    threadId,
    message,
    threadOpening,
    pullRequest,
    approvedBefore
  }) => {
    const instructions = await Promise.all(
      instructionFiles.map((file) => {
        return readFile(file, 'utf8')
      })
    )
    const { isWhole, patches } = shownPatchesOf(pullRequest)
    const neverBlindPaths = pullRequest.files.flatMap(({ path, isOwned }) => {
      const isNeverBlind = neverBlind.some((glob) => {
        return matchesGlob(path, glob)
      })

      return isOwned && isNeverBlind ? [path] : []
    })
    const comparable = approvedBefore.flatMap((approved) => {
      const shown = shownPatchesOf(approved)

      return shown.isWhole && lengthOf(shown.patches) <= MAX_APPROVED_LENGTH
        ? [{ approved, ownedFiles: shown.patches }]
        : []
    })
    const outputSchema = verdictSchema.extend({
      repeats: z
        .enum([
          NONE,
          ...comparable.map(({ approved }) => {
            return approved.key
          })
        ])
        .meta({ description: REVIEW_VERDICT_FIELDS.repeats })
    })
    const askModel = async () => {
      return chat({
        adapter,
        threadId,
        systemPrompts: [REVIEW_SORTER_PROMPT, ...instructions],
        messages: [
          {
            role: 'user',
            content: reviewRequestPrompt({
              message,
              threadOpening,
              pullRequest,
              patches,
              neverBlindPaths,
              approvedBefore: comparable.map(({ approved, ownedFiles }) => {
                return { key: approved.key, ownedFiles }
              })
            })
          }
        ],
        outputSchema,
        middleware: tracedCalls({
          tracer: workcellTracer(observability),
          meter: workcellMeter(observability),
          pricing,
          attributesOf: () => {
            return {
              'gen_ai.conversation.id': threadId,
              'workcell.review_request.url': pullRequest.url
            }
          }
        })
      })
    }
    const answer = await new AsyncRetryer(askModel, {
      maxAttempts: ANSWER_ATTEMPTS
    }).execute()

    if (answer === undefined) {
      throw new Error(`The sorter gave no verdict on ${pullRequest.url}.`)
    }

    const { repeats, ...verdict } = answer
    const repeated = comparable.find(({ approved }) => {
      return approved.key === repeats
    })?.approved

    return {
      ...verdict,
      kind: isWhole && neverBlindPaths.length === 0 ? verdict.kind : 'review',
      neverBlindPaths,
      ...(repeated === undefined ? {} : { repeated })
    }
  }
}
