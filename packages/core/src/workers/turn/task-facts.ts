import { createExtensionPoint } from '@tanstack/ai-harness'
import {
  branchFact,
  shallowCloneFact,
  workerIdentityPrompt
} from '#/prompts/worker.ts'
import type { WorkerMetadata } from '#/session/metadata.ts'
import type { RepositorySandboxes } from '#/workers/sandbox/repository-sandboxes.ts'

type TaskFact = (metadata: WorkerMetadata) => string | undefined

export const TaskFacts = createExtensionPoint<TaskFact>('workcell/task-facts')

export const branchOfTask: TaskFact = ({ branch }) => {
  return branch === undefined ? undefined : branchFact(branch)
}

export function cloneHistoryOf(sandboxes: RepositorySandboxes): TaskFact {
  return ({ repository }) => {
    const source = sandboxes[repository]?.sandbox.workspace?.source

    return source?.type === 'git' && source.depth !== 'full'
      ? shallowCloneFact(source.depth ?? 1)
      : undefined
  }
}

type PromptFacts = () => {
  metadata: WorkerMetadata | null
  facts: readonly TaskFact[]
}

export function workerPrompts(factsOf: PromptFacts) {
  return [
    {
      id: 'workcell/worker-identity',
      text: () => {
        const { metadata } = factsOf()

        return metadata === null ? '' : workerIdentityPrompt(metadata.name)
      }
    },
    {
      id: 'workcell/worker-facts',
      text: () => {
        const { metadata, facts } = factsOf()

        return taskFactsText(facts, metadata)
      },
      placement: 'context' as const
    }
  ]
}

function taskFactsText(
  facts: readonly TaskFact[],
  metadata: WorkerMetadata | null
) {
  return metadata === null
    ? ''
    : facts
        .flatMap((fact) => {
          return fact(metadata) ?? []
        })
        .join('\n')
}
