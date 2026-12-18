import { z } from 'zod'
import type { TeamReviews } from '@workcell/core'
import type { LogLine } from '#/connection/chat-logger.ts'
import type { ChatSurface } from '#/connection/chat-surface.ts'
import type { ReviewRelayLines } from '#/prompts/review-relay.ts'
import { settledCard } from './review-cards.ts'

const approvalSchema = z
  .string()
  .transform((value) => {
    const parsed: unknown = JSON.parse(value)

    return parsed
  })
  .pipe(z.object({ url: z.string(), headCommit: z.string() }))

export type ReviewApprovalClick = {
  user: string
  threadId: string
  messageId: string
  value: string
  asked: string
  tell: (text: string) => Promise<void>
}

type ReviewApprovalParams = {
  surface: ChatSurface
  reviews: Pick<TeamReviews, 'read' | 'approve'>
  approver: string
  mention: (userId: string) => string
  lines: ReviewRelayLines
  log: { info: LogLine; error: LogLine }
}

export function reviewApproval({
  surface,
  reviews,
  approver,
  mention,
  lines,
  log
}: ReviewApprovalParams) {
  const approving = new Set<string>()

  const settle = async (value: string) => {
    const approval = approvalSchema.parse(value)
    const pullRequest = await reviews.read(approval.url)

    if (
      pullRequest === null ||
      pullRequest.state === 'merged' ||
      pullRequest.state === 'closed' ||
      pullRequest.teamReview !== 'awaited'
    ) {
      return lines.settled
    }

    if (pullRequest.headCommit !== approval.headCommit) {
      return lines.moved
    }

    await reviews.approve(approval)
    log.info(approval, 'pull request approved by a click')

    return lines.approved(mention(approver))
  }

  return async ({
    user,
    threadId,
    messageId,
    value,
    asked,
    tell
  }: ReviewApprovalClick) => {
    if (user !== approver) {
      log.info({ user }, 'an approval click of someone else left alone')
      await tell(lines.notApprover)

      return
    }

    if (approving.has(messageId)) {
      return
    }

    approving.add(messageId)

    try {
      const end = await settle(value)

      try {
        await surface.edit({
          threadId,
          messageId,
          message: settledCard(asked, end)
        })
      } catch (error) {
        log.error({ error, messageId }, 'brief not edited after its click')
        await tell(end)
      }
    } catch (error) {
      log.error({ error, messageId }, 'review approval failed')
      await tell(lines.approvalFailed)
    } finally {
      approving.delete(messageId)
    }
  }
}
