import { z } from 'zod'
import {
  definePlugin,
  PermissionResources,
  PermissionRules,
  type PermissionRule
} from '@tanstack/ai-harness'
import {
  agentMetadataSchema,
  allowOnlyOn,
  mcpToolName,
  StarterOnlyTools,
  type McpServerEntry
} from '@workcell/core'
import type { LinearAppApi } from '#/delegation/agent-session-api.ts'
import {
  commentLine,
  createLine,
  linearPrompt,
  noWriteLine,
  TICKET_CREATION
} from '#/prompts/linear.ts'

const LINEAR_MCP_URL = 'https://mcp.linear.app/mcp'

const SERVER_NAME = 'linear'

function linearTool(name: string) {
  return mcpToolName(SERVER_NAME, name)
}

const READ_SERVER_TOOLS = [
  'get_issue',
  'list_comments',
  'list_issues',
  'get_milestone',
  'list_milestones',
  'get_document',
  'get_project',
  'list_projects',
  'get_team',
  'list_teams',
  'get_user',
  'list_users',
  'list_issue_labels',
  'list_issue_statuses'
]

const READ_TOOLS = READ_SERVER_TOOLS.map(linearTool)

const COMMENT_SERVER_TOOL = 'save_comment'

const ISSUE_SERVER_TOOL = 'save_issue'

const COMMENT_TOOL = linearTool(COMMENT_SERVER_TOOL)

const ISSUE_TOOL = linearTool(ISSUE_SERVER_TOOL)

const NEW_ISSUE = 'create an issue'

const issueInputSchema = z.looseObject({ id: z.string().optional() })

function issueTarget(input: unknown) {
  const { id } = issueInputSchema.parse(input)

  return id === undefined ? NEW_ISSUE : `edit issue ${id}`
}

const commentInputSchema = z.looseObject({
  id: z.string().optional(),
  parentId: z.string().optional(),
  issueId: z.string().optional()
})

const OWN_TICKET_COMMENT = 'comment on the own ticket'

function commentTarget(input: unknown, ownTicket: string | undefined) {
  const { id, parentId, issueId, ...rest } = commentInputSchema.parse(input)
  const hasOtherParent = Object.keys(rest).some((key) => {
    return key.endsWith('Id')
  })

  if (id !== undefined) {
    return `edit comment ${id}`
  }

  if (parentId !== undefined) {
    return `reply to comment ${parentId}`
  }

  if (issueId !== undefined && !hasOtherParent) {
    return issueId === ownTicket
      ? OWN_TICKET_COMMENT
      : `comment on issue ${issueId}`
  }

  return 'comment outside an issue'
}

type LinearAccess = 'read' | 'comment' | 'create'

type AgentMetadata = z.infer<typeof agentMetadataSchema>

const READ_RULES: PermissionRule[] = [
  { tool: linearTool('*'), decision: 'deny' },
  ...READ_TOOLS.map((tool): PermissionRule => {
    return { tool, decision: 'allow', kind: 'read' }
  })
]

const COMMENT_RULES = allowOnlyOn({
  tool: COMMENT_TOOL,
  resource: OWN_TICKET_COMMENT,
  kind: 'execute'
})

const CREATE_RULES: PermissionRule[] = [
  { tool: ISSUE_TOOL, resource: NEW_ISSUE, decision: 'allow' }
]

type StarterOnlyTool = { tool: string; action: string }

type LinearRights = {
  writes: string[]
  rules: PermissionRule[]
  starterOnly: StarterOnlyTool[]
  writeLine: (ownTicket: string | undefined) => string
}

const RIGHTS: Record<LinearAccess, LinearRights> = {
  read: {
    writes: [],
    rules: READ_RULES,
    starterOnly: [],
    writeLine: noWriteLine
  },
  comment: {
    writes: [COMMENT_SERVER_TOOL],
    rules: [...READ_RULES, ...COMMENT_RULES],
    starterOnly: [],
    writeLine: (ownTicket) => {
      return ownTicket === undefined
        ? noWriteLine()
        : commentLine(ownTicket, COMMENT_TOOL)
    }
  },
  create: {
    writes: [ISSUE_SERVER_TOOL],
    rules: [...READ_RULES, ...CREATE_RULES],
    starterOnly: [{ tool: ISSUE_TOOL, action: TICKET_CREATION }],
    writeLine: () => {
      return createLine(ISSUE_TOOL)
    }
  }
}

type LinearServerParams = ({ app: LinearAppApi } | { secretName: string }) & {
  access?: LinearAccess
}

export function linearServer({
  access = 'comment',
  ...identity
}: LinearServerParams) {
  const rights = RIGHTS[access]
  const kept = [...READ_SERVER_TOOLS, ...rights.writes]

  return {
    [SERVER_NAME]: {
      url: LINEAR_MCP_URL,
      ...('app' in identity
        ? { fetch: identity.app.authorizedFetch }
        : { secretName: identity.secretName }),
      trusted: true,
      tools: kept,
      allow: kept,
      plugins: [linearRules(rights)]
    } satisfies McpServerEntry
  }
}

function linearRules(rights: LinearRights) {
  return definePlugin({
    name: 'workcell/linear-permissions',
    metadataSchema: agentMetadataSchema,
    setup: (setupContext) => {
      let metadata: AgentMetadata = {}

      return {
        onTurnStart: async () => {
          const entry = await setupContext.session.indexEntry()
          metadata = entry?.metadata ?? {}
        },
        prompts: [
          () => {
            return linearPrompt(READ_TOOLS, rights.writeLine(metadata.subject))
          }
        ],
        contribute: [
          ...rights.rules.map((rule) => {
            return PermissionRules.item(rule)
          }),
          PermissionResources.item({
            [COMMENT_TOOL]: {
              commands: (input) => {
                return [commentTarget(input, metadata.subject)]
              }
            },
            [ISSUE_TOOL]: {
              commands: (input) => {
                return [issueTarget(input)]
              }
            }
          }),
          ...rights.starterOnly.map((tool) => {
            return StarterOnlyTools.item(tool)
          })
        ]
      }
    }
  })
}
