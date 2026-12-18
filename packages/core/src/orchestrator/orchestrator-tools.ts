import { definePlugin, PermissionRules } from '@tanstack/ai-harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import { senderPrompt, waysInPrompt } from '#/prompts/orchestrator.ts'
import type { WaysIn } from './ways-in.ts'
import { LIST_WORKERS, WORKER_TOOL_NAMES } from './worker-tool-names.ts'

const TOOLS_PLUGIN = 'workcell/orchestrator-tools'

const WORKER_ACTIONS = WORKER_TOOL_NAMES.filter((name) => {
  return name !== LIST_WORKERS
})

type OrchestratorToolsParams = {
  waysIn: WaysIn
  isStarter: IsStarter
}

export function orchestratorTools({
  waysIn,
  isStarter
}: OrchestratorToolsParams) {
  return definePlugin({
    name: TOOLS_PLUGIN,
    setup: () => {
      return {
        prompts: [
          ...(waysIn.facts().length === 0
            ? []
            : [
                {
                  id: `${TOOLS_PLUGIN}:ways-in`,
                  placement: 'context' as const,
                  text: () => {
                    return waysInPrompt(waysIn.facts())
                  }
                }
              ]),
          {
            id: `${TOOLS_PLUGIN}:sender`,
            placement: 'context',
            text: ({ run }) => {
              return senderPrompt(run.user, isStarter)
            }
          }
        ],
        contribute: [
          PermissionRules.item({
            tool: LIST_WORKERS,
            decision: 'allow',
            kind: 'read'
          }),
          ...WORKER_ACTIONS.map((tool) => {
            return PermissionRules.item({ tool, decision: 'allow' })
          })
        ]
      }
    }
  })
}
