import type { SlackAdapter } from '@chat-adapter/slack'
import { chatThreadContexts } from '@workcell/chat'
import { SLACK_CHAT_MARK } from './slack-chat-mark.ts'
import { slackThreadUrl } from './slack-thread-links.ts'

type SlackWorkspace = { name: string; url: string }

type SlackConsoleChatParams = {
  adapter: SlackAdapter
}

export function slackConsoleChat({ adapter }: SlackConsoleChatParams) {
  const contexts = chatThreadContexts(adapter)
  let workspace: Promise<SlackWorkspace | null> | null = null

  const readWorkspace = async (): Promise<SlackWorkspace | null> => {
    try {
      const { team, url } = await adapter.webClient.auth.test()

      return team === undefined || url === undefined
        ? null
        : { name: team, url }
    } catch {
      workspace = null

      return null
    }
  }

  const workspaceOf = () => {
    workspace ??= readWorkspace()

    return workspace
  }

  const describe = async (threadId: string) => {
    const [context, slackWorkspace] = await Promise.all([
      contexts.describe(threadId),
      workspaceOf()
    ])

    if (slackWorkspace === null) {
      return context
    }

    const { channel } = adapter.decodeThreadId(threadId)

    return {
      ...context,
      place: {
        ...context.place,
        url: new URL(`archives/${channel}`, slackWorkspace.url).href
      },
      workspace: slackWorkspace,
      threadUrl: slackThreadUrl({
        adapter,
        chatThreadId: threadId,
        workspaceUrl: slackWorkspace.url
      })
    }
  }

  const threadUrl = async (threadId: string) => {
    const slackWorkspace = await workspaceOf()

    return slackWorkspace === null
      ? undefined
      : slackThreadUrl({
          adapter,
          chatThreadId: threadId,
          workspaceUrl: slackWorkspace.url
        })
  }

  return {
    ...SLACK_CHAT_MARK,
    orchestrator: contexts.orchestrator,
    person: contexts.person,
    describe,
    threadUrl
  }
}
