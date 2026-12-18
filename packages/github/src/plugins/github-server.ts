import type { HarnessPlugin } from '@tanstack/ai-harness'
import type { McpServerEntry } from '@workcell/core'
import type { GithubReader } from '#/api/github-reader.ts'
import { GITHUB_SECRET_NAMES } from '#/sandbox/github-egress.ts'
import { GITHUB_SERVER } from './github-tool-name.ts'
import {
  IDENTITY_TOOL,
  OWN_PULL_REQUEST_WRITES,
  pullRequestRules
} from './own-pull-request.ts'
import { READ_TOOLS, readRules } from './read-rules.ts'

const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/'

const [GITHUB_TOKEN_NAME] = GITHUB_SECRET_NAMES

type GithubServerParams = { secretName?: string; skills?: boolean } & (
  | { access: 'pull-request'; reader: GithubReader }
  | { access: 'read'; repositories: readonly string[] }
)

type GithubAccess = {
  kept: readonly string[]
  headers: Readonly<Record<string, string>>
  rules: HarnessPlugin
}

function accessOf(params: GithubServerParams): GithubAccess {
  return params.access === 'read'
    ? {
        kept: READ_TOOLS,
        headers: { 'X-MCP-Readonly': 'true' },
        rules: readRules(params.repositories)
      }
    : {
        kept: [...READ_TOOLS, IDENTITY_TOOL, ...OWN_PULL_REQUEST_WRITES],
        headers: {},
        rules: pullRequestRules(params.reader)
      }
}

const SKILLS_HEADERS = { 'X-MCP-Features': 'skills' }

export function githubServer(params: GithubServerParams) {
  const { kept, headers, rules } = accessOf(params)

  return {
    [GITHUB_SERVER]: {
      url: GITHUB_MCP_URL,
      secretName: params.secretName ?? GITHUB_TOKEN_NAME,
      headers: {
        ...headers,
        ...(params.skills === true ? SKILLS_HEADERS : {}),
        'X-MCP-Tools': kept.join(','),
        'X-MCP-Lockdown': 'true'
      },
      trusted: true,
      tools: kept,
      allow: kept,
      plugins: [rules],
      skills: params.skills
    } satisfies McpServerEntry
  }
}
