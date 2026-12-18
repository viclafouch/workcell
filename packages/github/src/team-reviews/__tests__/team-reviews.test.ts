import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  refuseInvalidQuery,
  testOctokit
} from '#/api/__tests__/test-octokit.ts'
import { githubTeamReviews } from '#/team-reviews/team-reviews.ts'

const TEAM = 'acme/frontend'

const URL_OF_PULL_REQUEST = 'https://github.com/acme/app/pull/7'

const HEAD = 'a1b2c3d4e5f60000000000000000000000000000'

const CODEOWNERS = [
  '/docs/ @acme/docs',
  'packages/ui/* @acme/frontend # root files only',
  '/lock.yaml @acme/frontend @acme/backend',
  'packages/ui/.env.example'
].join('\n')

function review(state: string, team: string) {
  return {
    state,
    author: { login: 'monalisa' },
    onBehalfOf: { nodes: [{ combinedSlug: team }] }
  }
}

const PULL_REQUEST = {
  number: 7,
  title: 'Encrypt the tax ids',
  body: 'The ids rest encrypted.',
  url: URL_OF_PULL_REQUEST,
  state: 'OPEN',
  isDraft: false,
  headRefOid: HEAD,
  author: { __typename: 'User', login: 'octocat' },
  latestOpinionatedReviews: { nodes: [] },
  baseRef: {
    target: {
      github: { object: { text: CODEOWNERS, isTruncated: false } },
      root: null,
      docs: null
    }
  }
}

const FILES = [
  { filename: 'lock.yaml', patch: '+kms: 1' },
  { filename: 'packages/ui/package.json' },
  { filename: 'packages/ui/src/button.ts' },
  { filename: 'packages/ui/.env.example' },
  {
    filename: 'moved.json',
    previous_filename: 'packages/ui/moved.json'
  }
]

const APPROVED_URL = 'https://github.com/acme/app/pull/3'

const APPROVED_BY_TEAM = {
  latestOpinionatedReviews: { nodes: [review('APPROVED', TEAM)] }
}

const SAME_FILES = {
  files: { nodes: [{ path: 'apps/b/package.json' }, { path: 'lock.yaml' }] }
}

const SAME_AUTHOR = [
  { number: 7, url: URL_OF_PULL_REQUEST, ...APPROVED_BY_TEAM, ...SAME_FILES },
  {
    number: 4,
    url: 'https://github.com/acme/app/pull/4',
    latestOpinionatedReviews: { nodes: [review('APPROVED', 'acme/docs')] },
    ...SAME_FILES
  },
  {
    number: 5,
    url: 'https://github.com/acme/app/pull/5',
    ...APPROVED_BY_TEAM,
    files: { nodes: [{ path: 'README.md' }] }
  },
  { number: 3, url: APPROVED_URL, ...APPROVED_BY_TEAM, ...SAME_FILES }
]

const searches: string[] = []

const answers = new Map<'pullRequest', unknown>()

const reviews: unknown[] = []

const network = setupServer(
  http.post('https://api.github.com/graphql', async ({ request }) => {
    const { query, variables } = z
      .object({
        query: z.string(),
        variables: z.looseObject({ search: z.string().optional() })
      })
      .parse(await request.json())

    if (variables.search !== undefined) {
      searches.push(variables.search)
    }

    return (
      refuseInvalidQuery(query) ??
      HttpResponse.json({
        data: {
          repository: { pullRequest: answers.get('pullRequest') },
          search: { nodes: SAME_AUTHOR }
        }
      })
    )
  }),
  http.get('https://api.github.com/repos/acme/app/pulls/:number/files', () => {
    return HttpResponse.json(FILES)
  }),
  http.post(
    'https://api.github.com/repos/acme/app/pulls/7/reviews',
    async ({ request }) => {
      reviews.push(await request.json())

      return HttpResponse.json({ id: 1 })
    }
  )
)

const reviewsOfTeam = githubTeamReviews({
  octokit: testOctokit('github_pat_reviews'),
  team: TEAM
})

describe('the reviews of a team on GitHub', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    answers.set('pullRequest', PULL_REQUEST)
    reviews.length = 0
  })

  it('finds each pull request link of a message once', () => {
    expect(
      reviewsOfTeam.urlsIn(
        `[ui](${URL_OF_PULL_REQUEST}) and ${URL_OF_PULL_REQUEST}/files, not https://github.com/acme/app/issues/8`
      )
    ).toStrictEqual([URL_OF_PULL_REQUEST])
  })

  it('marks the files the team owns on the base branch, a moved one included', async () => {
    const request = await reviewsOfTeam.read(URL_OF_PULL_REQUEST)

    expect(request).toMatchObject({
      key: '#7',
      author: 'octocat',
      state: 'open',
      headCommit: HEAD,
      teamReview: 'awaited'
    })
    expect(
      request?.files
        .filter(({ isOwned }) => {
          return isOwned
        })
        .map(({ path }) => {
          return path
        })
    ).toStrictEqual(['lock.yaml', 'packages/ui/package.json', 'moved.json'])
  })

  it.each([
    ['awaited', 'no review stands, as after a push that dismissed it', []],
    ['awaited', 'another team approved', [review('APPROVED', 'acme/docs')]],
    [
      'awaited',
      'the team asked for changes',
      [review('CHANGES_REQUESTED', TEAM)]
    ],
    ['given', 'the team approved', [review('APPROVED', TEAM)]]
  ])('is %s when %s', async (teamReview, _case, nodes) => {
    answers.set('pullRequest', {
      ...PULL_REQUEST,
      latestOpinionatedReviews: { nodes }
    })

    expect(await reviewsOfTeam.read(URL_OF_PULL_REQUEST)).toMatchObject({
      teamReview
    })
  })

  it('is not needed when the team owns no file', async () => {
    answers.set('pullRequest', { ...PULL_REQUEST, baseRef: null })

    expect(await reviewsOfTeam.read(URL_OF_PULL_REQUEST)).toMatchObject({
      teamReview: 'not-needed'
    })
  })

  it('finds the pull requests of the same author that the team approved on the same files', async () => {
    const approved = await reviewsOfTeam.approvedLike({
      key: '#7',
      title: '',
      description: '',
      url: URL_OF_PULL_REQUEST,
      state: 'open',
      headCommit: HEAD,
      teamReview: 'awaited',
      author: 'octocat',
      files: [
        { path: 'apps/a/package.json', isOwned: true },
        { path: 'apps/a/main.ts', isOwned: false }
      ]
    })

    expect(searches.at(-1)).toContain('repo:acme/app is:pr author:octocat')
    expect(approved).toHaveLength(1)
    expect(approved[0]).toMatchObject({
      url: APPROVED_URL,
      approver: 'monalisa'
    })
  })

  it('approves the commit it was given', async () => {
    await reviewsOfTeam.approve({ url: URL_OF_PULL_REQUEST, headCommit: HEAD })

    expect(reviews).toStrictEqual([{ commit_id: HEAD, event: 'APPROVE' }])
  })
})
