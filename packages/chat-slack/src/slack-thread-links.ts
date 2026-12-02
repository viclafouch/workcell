import type { SlackAdapter } from '@chat-adapter/slack'
import { threadOf } from '@workcell/chat'
import type { FeedbackOptions } from '@workcell/core'

const SLACK_THREAD_PREFIX = 'slack:'

type SlackThreadLinksParams = {
  adapter: SlackAdapter
  workspaceUrl: string
}

type SlackThreadUrlParams = {
  adapter: SlackAdapter
  chatThreadId: string
  workspaceUrl: string
}

export function slackThreadUrl({
  adapter,
  chatThreadId,
  workspaceUrl
}: SlackThreadUrlParams) {
  if (!chatThreadId.startsWith(SLACK_THREAD_PREFIX)) {
    return
  }

  const { channel, threadTs } = adapter.decodeThreadId(chatThreadId)

  return new URL(
    `archives/${channel}/p${threadTs.replace('.', '')}`,
    workspaceUrl
  ).href
}

export function slackThreadLinks({
  adapter,
  workspaceUrl
}: SlackThreadLinksParams): NonNullable<FeedbackOptions['threadLink']> {
  return ({ threadId, metadata }) => {
    return slackThreadUrl({
      adapter,
      chatThreadId: threadOf(metadata) ?? threadId,
      workspaceUrl
    })
  }
}
