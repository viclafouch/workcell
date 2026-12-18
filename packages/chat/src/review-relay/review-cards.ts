import type { ActionsElement, CardChild, LinkButtonElement } from 'chat'
import type { TeamApproval } from '@workcell/core'
import type { ChatMessage } from '#/connection/chat-surface.ts'
import type { ReviewRelayLines } from '#/prompts/review-relay.ts'

export const APPROVE_REVIEW_ACTION = 'review_request_approve'

type BriefCardParams = {
  line: string
  lines: ReviewRelayLines
  pullRequest: TeamApproval
  messageUrl: string | undefined
  approver?: string
}

export function briefCard({
  line,
  lines,
  pullRequest: { url, headCommit },
  messageUrl,
  approver
}: BriefCardParams): ChatMessage {
  const approve =
    approver === undefined
      ? []
      : [
          {
            type: 'button' as const,
            id: APPROVE_REVIEW_ACTION,
            label: lines.approve,
            style: 'primary' as const,
            value: JSON.stringify({ url, headCommit }),
            visibleTo: [approver]
          }
        ]

  return cardOf(
    line,
    actionsOf([...approve, ...messageButton(lines, messageUrl)])
  )
}

type UnreadCardParams = Pick<BriefCardParams, 'line' | 'lines' | 'messageUrl'>

export function unreadCard({ line, lines, messageUrl }: UnreadCardParams) {
  return cardOf(line, actionsOf(messageButton(lines, messageUrl)))
}

function messageButton(
  lines: ReviewRelayLines,
  messageUrl: string | undefined
): LinkButtonElement[] {
  return messageUrl === undefined
    ? []
    : [
        {
          type: 'link-button',
          id: 'review_request_message',
          label: lines.openMessage,
          url: messageUrl
        }
      ]
}

function actionsOf(buttons: ActionsElement['children']): CardChild[] {
  return buttons.length === 0 ? [] : [{ type: 'actions', children: buttons }]
}

export function settledCard(line: string, end: string): ChatMessage {
  return cardOf(line, [{ type: 'text', content: end, style: 'muted' }])
}

function cardOf(line: string, children: CardChild[]): ChatMessage {
  return {
    fallbackText: line,
    card: {
      type: 'card',
      children: [{ type: 'text', content: line }, ...children]
    }
  }
}
