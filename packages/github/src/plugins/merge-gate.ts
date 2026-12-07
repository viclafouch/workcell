import { z } from 'zod'
import type { ChatMiddleware } from '@tanstack/ai'
import { definePlugin } from '@tanstack/ai-harness'
import { MERGE_GATE_REFUSAL } from '#/prompts/github.ts'
import { githubTool } from './github-tool-name.ts'

const MERGE_GATE = 'workcell/github-merge-gate'

const SERVER_MERGE_TOOL = githubTool('merge_pull_request')

const SEGMENT_SEPARATORS = /&&|\|\||[;|\n]/u

const commandArgsSchema = z.object({ command: z.string() })

const QUOTES = /^['"]+|['"]+$/gu

function basenamesOf(segment: string) {
  return segment
    .trim()
    .split(/\s+/u)
    .map((word) => {
      return word.replaceAll(QUOTES, '').split('/').at(-1)
    })
}

function isGithubMerge(segment: string) {
  const programs = basenamesOf(segment)
  const fromGh = programs.slice(programs.indexOf('gh'))

  return (
    programs.includes('gh') && fromGh.includes('pr') && fromGh.includes('merge')
  )
}

const guard: ChatMiddleware = {
  name: MERGE_GATE,
  onGuardToolCall: (_ctx, { toolName, args }) => {
    const command = commandArgsSchema.safeParse(args).data?.command
    const isAMerge =
      toolName === SERVER_MERGE_TOOL ||
      (toolName === 'bash' &&
        command !== undefined &&
        command.split(SEGMENT_SEPARATORS).some(isGithubMerge))

    return isAMerge
      ? { type: 'skip', result: { error: MERGE_GATE_REFUSAL } }
      : undefined
  }
}

export const pullRequestMergeGate = definePlugin({
  name: MERGE_GATE,
  setup: () => {
    return { middleware: [guard] }
  }
})
