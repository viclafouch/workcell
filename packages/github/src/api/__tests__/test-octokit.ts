import { HttpResponse } from 'msw/http'
import { validate } from '@octokit/graphql-schema'
import { GithubOctokit } from '#/api/github-octokit.ts'

export function testOctokit(auth: string) {
  return new GithubOctokit({ auth, throttle: { enabled: false } })
}

export function refuseInvalidQuery(query: string) {
  const errors = validate(query)

  return errors.length === 0
    ? undefined
    : HttpResponse.json({
        errors: errors.map(({ message }) => {
          return { message }
        })
      })
}

export function notFoundError(path: string[], message: string) {
  return { type: 'NOT_FOUND', path, message }
}
