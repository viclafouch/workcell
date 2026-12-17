import type {
  AppBridge,
  McpUiHostContext
} from '@modelcontextprotocol/ext-apps/app-bridge'

type ToolResult = Parameters<AppBridge['sendToolResult']>[0]

type ToolCall = Parameters<NonNullable<AppBridge['oncalltool']>>[0]

export type OpenPanelParams = {
  html: string
  result: ToolResult
  answers: Record<string, ToolResult>
  theme: NonNullable<McpUiHostContext['theme']>
}

declare global {
  var toolCalls: ToolCall[]
  var openedLinks: string[]
  var openPanel: (params: OpenPanelParams) => Promise<void>
}
