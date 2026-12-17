import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { authorizedHeaders, type McpServers } from '#/mcp/mcp-servers.ts'
import type { McpSkillServer } from './mcp-skill-source.ts'

type HandSkillServersParams = {
  servers: McpServers
  secrets: Readonly<Record<string, string>>
}

export function handSkillServers({
  servers,
  secrets
}: HandSkillServersParams): McpSkillServer[] {
  return Object.entries(servers).flatMap(
    ([server, { url, secretName, headers, fetch, skills }]) => {
      if (skills !== true) {
        return []
      }

      const requestInit = {
        headers: authorizedHeaders({ server, secretName, headers, secrets })
      }

      return [
        {
          prefix: server,
          server: () => {
            return new StreamableHTTPClientTransport(new URL(url), {
              fetch,
              requestInit
            })
          }
        }
      ]
    }
  )
}
