import { definePlugin } from '@tanstack/ai-harness'
import { TaskFacts } from '@workcell/core'
import { issueFact, issueKeyParts } from '#/prompts/issues.ts'

export const issueTaskFact = definePlugin({
  name: 'workcell/github-issue-fact',
  setup: () => {
    return {
      contribute: [
        TaskFacts.item(({ subject }) => {
          return subject === undefined || issueKeyParts(subject) === undefined
            ? undefined
            : issueFact(subject)
        })
      ]
    }
  }
})
