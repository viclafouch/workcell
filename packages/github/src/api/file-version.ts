import { splitRepository, type GithubOctokit } from './github-octokit.ts'

type GithubFileVersionParams = {
  octokit: GithubOctokit
  repository: string
  ref: string
  path: string
}

export function githubFileVersion({
  octokit,
  repository,
  ref,
  path
}: GithubFileVersionParams) {
  return async (signal?: AbortSignal) => {
    const { data } = await octokit.request(
      'GET /repos/{owner}/{repo}/contents/{path}',
      { ...splitRepository(repository), path, ref, request: { signal } }
    )

    if (Array.isArray(data)) {
      throw new TypeError(`${path} of ${repository} on ${ref} is a folder.`)
    }

    return data.sha
  }
}
