import { describe, expect, it } from 'vitest'
import { pullRequestRefOf } from '#/api/pull-request-ref.ts'

describe('the pull request a link names', () => {
  it('reads the owner, the repository and the number of a pull request', () => {
    expect(
      pullRequestRefOf('https://github.com/acme/app/pull/7')
    ).toStrictEqual({ owner: 'acme', repo: 'app', number: 7 })
  })

  it.each([
    'https://github.com/acme/app/issues/7',
    'https://github.com/acme/app/pull/new',
    'https://gitlab.com/acme/app/pull/7',
    ''
  ])('reads nothing in "%s"', (link) => {
    expect(pullRequestRefOf(link)).toBeUndefined()
  })
})
