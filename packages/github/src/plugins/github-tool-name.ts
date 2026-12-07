import { mcpToolName } from '@workcell/core'

export const GITHUB_SERVER = 'github'

export function githubTool(tool: string) {
  return mcpToolName(GITHUB_SERVER, tool)
}
