import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import {
  Client,
  StreamableHTTPClientTransport,
  type Transport
} from '@modelcontextprotocol/client'
import {
  SkillsClient,
  type Skill
} from '@modelcontextprotocol/client/ext/skills'
import {
  StdioClientTransport,
  type StdioServerParameters
} from '@modelcontextprotocol/client/stdio'
import { trace } from '@opentelemetry/api'
import type { SkillSource } from '@tanstack/ai-skills'
import { toSdkLogger, type LeveledLog } from '#/host/tanstack-logger.ts'
import type { SkillVersions } from './skill-versions.ts'

const SKILL_FILE = 'SKILL.md'

const CLIENT_INFO = { name: 'workcell', version: '1.0.0' }

type Connection = {
  client: Client
  skills: SkillsClient
}

type LiveConnection = {
  connection?: Promise<Connection>
}

export type McpSkillServer = {
  prefix: string
  server: StdioServerParameters | URL | (() => Transport)
  repository?: string
}

type McpSkillSourceParams = McpSkillServer & {
  log: LeveledLog
  versions?: SkillVersions
}

function stdioTransport(server: StdioServerParameters, log: LeveledLog) {
  const transport = new StdioClientTransport({ ...server, stderr: 'pipe' })

  if (transport.stderr instanceof Readable) {
    createInterface({ input: transport.stderr }).on('line', (line) => {
      log.info({ stderr: line }, 'The skills server wrote to stderr.')
    })
  }

  return transport
}

function transportOf({ server }: McpSkillServer, log: LeveledLog) {
  if (typeof server === 'function') {
    return server()
  }

  return server instanceof URL
    ? new StreamableHTTPClientTransport(server)
    : stdioTransport(server, log)
}

const SCHEME = /^[a-z][\d+.a-z-]*:\/\//iu

function folderOf(skill: Skill) {
  return rootOf(skill).replace(SCHEME, '').replace(/\/$/u, '')
}

function rootOf(skill: Skill) {
  return skill.uri.slice(0, -SKILL_FILE.length)
}

function manifestOf(skill: Skill) {
  return skill.resources === 'dynamic'
    ? []
    : skill.resources.map(({ uri, digest }) => {
        return { path: uri.slice(rootOf(skill).length), digest }
      })
}

function resourcePaths(skill: Skill) {
  return manifestOf(skill).flatMap(({ path }) => {
    return path === SKILL_FILE ? [] : [path]
  })
}

function hasManifest(skill: Skill) {
  return skill.resources !== 'dynamic'
}

function digestsOf(skill: Skill) {
  return Object.fromEntries(
    manifestOf(skill).map(({ path, digest }) => {
      return [path, digest]
    })
  )
}

export function mcpSkillSource({
  prefix,
  server,
  log,
  versions
}: McpSkillSourceParams): SkillSource & AsyncDisposable {
  const live: LiveConnection = {}

  const open = async () => {
    const client = new Client(CLIENT_INFO, {
      logger: toSdkLogger(log),
      openTelemetry: true
    })
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the SDK client exposes its close only as onclose
    client.onclose = () => {
      delete live.connection
    }

    await client.connect(transportOf({ prefix, server }, log))

    const skills = new SkillsClient(client)

    if (!skills.supported) {
      await client.close()
      throw new Error(
        `The MCP server of the ${prefix} skills does not serve the Skills extension.`
      )
    }

    return { client, skills }
  }

  const dropConnection = async () => {
    const [opened] = await Promise.allSettled([live.connection])
    delete live.connection

    if (opened.status === 'fulfilled') {
      await opened.value?.client.close()
    }
  }

  const connect = async () => {
    live.connection ??= open()

    try {
      const { skills } = await live.connection

      return skills
    } catch (error) {
      delete live.connection
      throw error
    }
  }

  const nameOf = (skill: Skill) => {
    const folder = folderOf(skill)
    const nameStart = folder.lastIndexOf('/')

    return nameStart === -1
      ? `${prefix}:${folder}`
      : `${folder.slice(0, nameStart)}:${folder.slice(nameStart + 1)}`
  }

  const warnedClashes = new Set<string>()

  const withoutClashes = (skills: readonly Skill[]) => {
    return [...Map.groupBy(skills, nameOf)].flatMap(([name, named]) => {
      if (named.length === 1) {
        return named
      }

      if (!warnedClashes.has(name)) {
        warnedClashes.add(name)
        log.warn(
          {
            name,
            uris: named
              .map(({ uri }) => {
                return uri
              })
              .toSorted()
          },
          'Two skills of the server get one name: the agents get neither.'
        )
      }

      return []
    })
  }

  const listed = async () => {
    const skills = await connect()

    try {
      const listing = await skills.list()

      return withoutClashes(listing.skills.filter(hasManifest))
    } catch (error) {
      await dropConnection()
      throw error
    }
  }

  const entryOf = async (name: string) => {
    const skills = await listed()
    const skill = skills.find((entry) => {
      return nameOf(entry) === name
    })

    if (skill === undefined) {
      throw new Error(`no skill named "${name}"`)
    }

    return skill
  }

  const read = async (name: string, ref?: string) => {
    const skill = await entryOf(name)
    const skills = await connect()

    return { skill, file: await skills.read(skill, ref) }
  }

  const changedFilesOf = async (name: string, skill: Skill) => {
    try {
      return (await versions?.record(name, digestsOf(skill))) ?? []
    } catch (error) {
      log.warn(
        { error, skill: name },
        'The host could not compare the skill with its last load: the trace skips it.'
      )

      return []
    }
  }

  const recordVersion = async (name: string, skill: Skill) => {
    const changedFiles = await changedFilesOf(name, skill)

    if (changedFiles.length > 0) {
      trace.getActiveSpan()?.addEvent('workcell.skill.changed', {
        'workcell.skill.name': name,
        'workcell.skill.changed_files': [...changedFiles]
      })
      log.info(
        { skill: name, changedFiles },
        'A skill changed since its last load.'
      )
    }
  }

  return {
    list: async () => {
      try {
        const skills = await listed()

        return skills.map((skill) => {
          return {
            name: nameOf(skill),
            description: skill.frontmatter.description
          }
        })
      } catch (error) {
        log.warn(
          { error, prefix },
          'The skills server is unavailable: the agents run without its skills.'
        )

        return []
      }
    },
    load: async (name) => {
      const { skill, file } = await read(name)
      await recordVersion(name, skill)

      return file.text ?? new TextDecoder().decode(file.bytes)
    },
    listResources: async (name) => {
      const skill = await entryOf(name)

      return resourcePaths(skill)
    },
    readResource: async (name, path) => {
      const { file } = await read(name, path)

      return file.text ?? file.bytes
    },
    [Symbol.asyncDispose]: dropConnection
  }
}

export function mcpSkillSources(
  servers: readonly McpSkillServer[],
  log: LeveledLog,
  versions?: SkillVersions
) {
  const sources = new Map<string, SkillSource & AsyncDisposable>()

  for (const server of servers) {
    if (!sources.has(server.prefix)) {
      sources.set(server.prefix, mcpSkillSource({ ...server, log, versions }))
    }
  }

  return {
    of: (listed: readonly McpSkillServer[] = []) => {
      return listed.flatMap(({ prefix }) => {
        return sources.get(prefix) ?? []
      })
    },
    [Symbol.asyncDispose]: async () => {
      await Promise.all(
        sources.values().map((source) => {
          return source[Symbol.asyncDispose]()
        })
      )
    }
  }
}
