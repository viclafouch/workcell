import { z } from 'zod'
import type { ChatMiddleware, ToolCall } from '@tanstack/ai'
import {
  createExtensionPoint,
  decidePermission,
  definePlugin,
  PermissionDecisionCapability,
  PermissionResources,
  PermissionRules,
  type PermissionRule,
  type ToolResources
} from '@tanstack/ai-harness'
import { DENIED_BY_RULE } from '#/host/failure-codes.ts'
import type { CommandDenial } from './permission-rules.ts'

const DENY_GUARD = 'workcell/deny-guard'

const CommandDenials = createExtensionPoint<CommandDenial>(
  'workcell/command-denials'
)

export function commandDenialItems(denial: CommandDenial) {
  return [
    ...denial.rules.map((rule) => {
      return PermissionRules.item(rule)
    }),
    CommandDenials.item(denial)
  ]
}

const PERMISSION_DENIAL = 'A permission rule denies this tool.'

const RULE_DENIAL = `${DENIED_BY_RULE}: ${PERMISSION_DENIAL}`

const ruleDenialSchema = z.object({
  error: z.enum([PERMISSION_DENIAL, RULE_DENIAL])
})

type DeclaredResources = Readonly<Record<string, ToolResources>>

const commandCallSchema = z.object({ command: z.string() })

type CommandCall = z.infer<typeof commandCallSchema>

function commandCallOf({
  function: { arguments: text }
}: ToolCall): CommandCall | null {
  try {
    return commandCallSchema.parse(JSON.parse(text))
  } catch {
    return null
  }
}

async function listed(
  entries: readonly ToolResources[],
  field: keyof ToolResources,
  input: unknown
) {
  const lists = await Promise.all(
    entries.map(async (entry) => {
      return (await entry[field]?.(input)) ?? []
    })
  )

  return lists.flat()
}

async function resourcesOf(
  declared: readonly DeclaredResources[],
  tool: string,
  input: unknown
) {
  const entries = declared.flatMap((item) => {
    return item[tool] === undefined ? [] : [item[tool]]
  })

  if (entries.length === 0) {
    return
  }

  const [paths, commands, outside, actions] = await Promise.all([
    listed(entries, 'paths', input),
    listed(entries, 'commands', input),
    listed(entries, 'outside', input),
    listed(entries, 'actions', input)
  ])

  return { paths, commands, outside, actions }
}

function matchesTool(rule: PermissionRule, tool: string) {
  return rule.tool.endsWith('*')
    ? tool.startsWith(rule.tool.slice(0, -1))
    : rule.tool === tool
}

function isHidden(rules: readonly PermissionRule[], tool: { name: string }) {
  const last = rules.findLast((rule) => {
    return matchesTool(rule, tool.name)
  })

  return last?.decision === 'deny' && last.resource === undefined
}

export function denyGuard(denials: readonly CommandDenial[]) {
  return definePlugin({
    name: DENY_GUARD,
    requires: [PermissionDecisionCapability],
    setup: (setupContext) => {
      const decide = setupContext.get(PermissionDecisionCapability)
      const declared = setupContext.collect(PermissionResources)
      const rules = setupContext.collect(PermissionRules)

      const reasonOf = async (tool: string, input: unknown) => {
        try {
          const resources = await resourcesOf(declared, tool, input)
          const denial = [
            ...denials,
            ...setupContext.collect(CommandDenials)
          ].find(({ rules: denialRules }) => {
            return (
              decidePermission(denialRules, tool, 'default', { resources }) ===
              'deny'
            )
          })

          return denial?.reason ?? null
        } catch {
          return null
        }
      }

      const isDenied = async (tool: string, input: unknown) => {
        try {
          const resources = await resourcesOf(declared, tool, input)

          return decide(tool, 'default', resources) === 'deny'
        } catch {
          return true
        }
      }

      const guard: ChatMiddleware = {
        name: DENY_GUARD,
        onGuardToolCall: async (_ctx, { toolName, args }) => {
          return (await isDenied(toolName, args))
            ? { type: 'skip', result: { error: RULE_DENIAL } }
            : undefined
        },
        onAfterToolCall: async (_ctx, { toolName, toolCall, result }) => {
          if (!ruleDenialSchema.safeParse(result).success) {
            return
          }

          const commandCall = commandCallOf(toolCall)
          const reason =
            commandCall === null ? null : await reasonOf(toolName, commandCall)

          return {
            type: 'replaceResult',
            result: {
              error: reason === null ? RULE_DENIAL : `${RULE_DENIAL} ${reason}`
            }
          }
        }
      }

      return {
        middleware: [guard],
        prepareTools: ({ tools }) => {
          return tools.filter((tool) => {
            return !isHidden(rules, tool)
          })
        }
      }
    }
  })
}
