import corePackage from '@workcell/core/package.json' with { type: 'json' }

const SERVER_CARD_SCHEMA =
  'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'

const SERVED_PROTOCOL_VERSIONS = ['2026-07-28', '2025-11-25']

export const MCP_SERVER_IDENTITY = {
  name: 'workcell/host',
  title: 'Workcell',
  version: corePackage.version,
  description:
    'Ask the orchestrator of a project, and start, follow and answer its coding agents.'
}

export function mcpServerCard(url: URL) {
  return {
    $schema: SERVER_CARD_SCHEMA,
    ...MCP_SERVER_IDENTITY,
    remotes: [
      {
        type: 'streamable-http' as const,
        url: url.href,
        headers: [
          {
            name: 'Authorization',
            description:
              'Bearer and the MCP token of a person of the project, from the secret store of the host.',
            isRequired: true,
            isSecret: true
          }
        ],
        supportedProtocolVersions: SERVED_PROTOCOL_VERSIONS
      }
    ]
  }
}
