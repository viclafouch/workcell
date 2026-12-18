import {
  definePlugin,
  PermissionResources,
  PermissionRules
} from '@tanstack/ai-harness'
import { allowOnlyOn } from '@workcell/core'
import { githubTool } from './github-tool-name.ts'
import { repositoryInputSchema } from './own-pull-request.ts'

export const READ_TOOLS = [
  'pull_request_read',
  'get_file_contents',
  'list_commits'
]

const LISTED_REPOSITORY = 'a repository of the list'

function readTarget(input: unknown, repositories: readonly string[]) {
  const { owner, repo } = repositoryInputSchema.parse(input)

  return repositories.includes(`${owner}/${repo}`)
    ? LISTED_REPOSITORY
    : `read ${owner}/${repo}`
}

export function readRules(repositories: readonly string[]) {
  return definePlugin({
    name: 'workcell/github-read-rules',
    setup: () => {
      return {
        contribute: [
          ...READ_TOOLS.flatMap((tool) => {
            return allowOnlyOn({
              tool: githubTool(tool),
              resource: LISTED_REPOSITORY,
              kind: 'read'
            })
          }).map((rule) => {
            return PermissionRules.item(rule)
          }),
          PermissionResources.item(
            Object.fromEntries(
              READ_TOOLS.map((tool) => {
                return [
                  githubTool(tool),
                  {
                    commands: (input: unknown) => {
                      return [readTarget(input, repositories)]
                    }
                  }
                ]
              })
            )
          )
        ]
      }
    }
  })
}
