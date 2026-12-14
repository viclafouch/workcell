import type { AnyTool, ChatMiddleware } from '@tanstack/ai'
import { definePlugin, type HarnessPlugin } from '@tanstack/ai-harness'
import type {
  HttpTransportConfig,
  McpTool,
  McpToolMetadata
} from '@tanstack/ai-mcp'
import { mcp } from '@tanstack/ai-mcp/harness'
import { StartRefusalError } from '#/host/start-refusal.ts'

export type McpServerEntry = {
  url: string
  secretName?: string
  headers?: HttpTransportConfig['headers']
  fetch?: HttpTransportConfig['fetch']
  tools?: readonly string[]
  allow?: readonly string[]
  plugins?: readonly HarnessPlugin[]
}

export type McpServers = Readonly<Record<string, McpServerEntry>>

type McpServersParams = {
  servers: McpServers
  secrets: Readonly<Record<string, string>>
  unruledWrite: 'ask' | 'deny'
}

type MountedTool = { server: string; tool: string; isReadOnly: boolean }

export function mcpToolName(server: string, tool: string) {
  return `${server}_${tool}`
}

function unruledWriteRefusal(tool: string, server: string) {
  return `${tool} changes data on ${server}, and the distribution does not allow it. Read with the read-only tools, or tell what you needed in your feedback.`
}

function mountedToolOf(
  tool: AnyTool,
  servers: McpServers
): MountedTool | undefined {
  const metadata: { mcp?: McpToolMetadata } | undefined = tool.metadata
  const server = metadata?.mcp?.serverId

  return server === undefined ||
    metadata?.mcp === undefined ||
    !Object.hasOwn(servers, server)
    ? undefined
    : {
        server,
        tool: metadata.mcp.serverToolName,
        isReadOnly: metadata.mcp.annotations?.readOnlyHint === true
      }
}

type ServerSecretName = { server: string; secretName: string }

export class McpSecretMissingError extends StartRefusalError {
  readonly server: string

  readonly secretName: string

  constructor({ server, secretName }: ServerSecretName) {
    super(
      `The MCP server ${server} names the secret ${secretName}, and the host holds no secret of that name. Store it in the secret store of the host, then start again.`
    )
    this.name = 'McpSecretMissingError'
    this.server = server
    this.secretName = secretName
  }

  get details() {
    return { server: this.server, secretName: this.secretName }
  }
}

export function bearerTokenOf(
  server: string,
  secretName: string | undefined,
  secrets: Readonly<Record<string, string>>
) {
  if (secretName === undefined) {
    return
  }

  const token = secrets[secretName]

  if (token === undefined) {
    throw new McpSecretMissingError({ server, secretName })
  }

  return token
}

export function mcpServers({
  servers,
  secrets,
  unruledWrite
}: McpServersParams): HarnessPlugin[] {
  if (Object.keys(servers).length === 0) {
    return []
  }

  const isUnruledWrite = ({ server, tool, isReadOnly }: MountedTool) => {
    return !isReadOnly && !(servers[server]?.allow ?? []).includes(tool)
  }

  const isKept = (mounted: MountedTool | undefined) => {
    const kept =
      mounted === undefined ? undefined : servers[mounted.server]?.tools

    return (
      mounted === undefined || kept === undefined || kept.includes(mounted.tool)
    )
  }

  return [
    mcp({
      servers: Object.fromEntries(
        Object.entries(servers).map(
          ([name, { url, secretName, headers, fetch }]) => {
            const token = bearerTokenOf(name, secretName, secrets)

            return [
              name,
              {
                type: 'http' as const,
                url,
                fetch,
                headers:
                  token === undefined
                    ? { ...headers }
                    : { ...headers, authorization: `Bearer ${token}` },
                needsApproval:
                  unruledWrite === 'ask' &&
                  ((tool: Pick<McpTool, 'name' | 'annotations'>) => {
                    return isUnruledWrite({
                      server: name,
                      tool: tool.name,
                      isReadOnly: tool.annotations?.readOnlyHint === true
                    })
                  })
              }
            ]
          }
        )
      )
    }),
    definePlugin({
      name: 'workcell/mcp-servers',
      setup: () => {
        const mountedByName = new Map<string, MountedTool>()
        const guard: ChatMiddleware = {
          name: 'workcell/mcp-unruled-writes',
          onGuardToolCall: (_ctx, { toolName }) => {
            const mounted = mountedByName.get(toolName)

            return unruledWrite === 'deny' &&
              mounted !== undefined &&
              isUnruledWrite(mounted)
              ? {
                  type: 'skip',
                  result: {
                    error: unruledWriteRefusal(toolName, mounted.server)
                  }
                }
              : undefined
          }
        }

        return {
          middleware: [guard],
          prepareTools: ({ tools }) => {
            return tools.flatMap((tool) => {
              const mounted = mountedToolOf(tool, servers)

              if (!isKept(mounted)) {
                return []
              }

              if (mounted === undefined) {
                return [tool]
              }

              mountedByName.set(
                mcpToolName(mounted.server, mounted.tool),
                mounted
              )

              return [
                mounted.isReadOnly
                  ? { ...tool, lazy: true, replay: 'safe' as const }
                  : { ...tool, lazy: true }
              ]
            })
          }
        }
      }
    }),
    ...Object.values(servers).flatMap((server) => {
      return server.plugins ?? []
    })
  ]
}
