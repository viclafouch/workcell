import type {
  Actor,
  Blob,
  Maybe,
  PullRequest,
  PullRequestReview,
  Team
} from '@octokit/graphql-schema'

const REVIEWS_READ = 100

const TEAMS_READ = 20

const SAME_AUTHOR_READ = 30

const FILES_READ = 100

const CODEOWNERS_PATHS = {
  github: '.github/CODEOWNERS',
  root: 'CODEOWNERS',
  docs: 'docs/CODEOWNERS'
} as const

const CODEOWNERS_FIELDS = Object.entries(CODEOWNERS_PATHS)
  .map(([name, path]) => {
    return `${name}: file(path: "${path}") { object { ... on Blob { text isTruncated } } }`
  })
  .join(' ')

const REVIEWS_FIELD = `latestOpinionatedReviews(first: ${REVIEWS_READ}) {
  nodes {
    state
    author { login }
    onBehalfOf(first: ${TEAMS_READ}) { nodes { combinedSlug } }
  }
}`

export const SAME_AUTHOR_QUERY = `query SameAuthor($search: String!) {
  search(type: ISSUE, first: ${SAME_AUTHOR_READ}, query: $search) {
    nodes {
      ... on PullRequest {
        number url
        ${REVIEWS_FIELD}
        files(first: ${FILES_READ}) { nodes { path } }
      }
    }
  }
}`

export const TEAM_REVIEW_QUERY = `query TeamReview($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number title body url state isDraft headRefOid
      author { __typename login }
      ${REVIEWS_FIELD}
      baseRef { target { ... on Commit { ${CODEOWNERS_FIELDS} } } }
    }
  }
}`

type CodeownersFile = Maybe<{
  object: Maybe<Pick<Blob, 'text' | 'isTruncated'>>
}>

export type ReviewedNode = {
  latestOpinionatedReviews: Maybe<{
    nodes: Maybe<
      Maybe<
        Pick<PullRequestReview, 'state'> & {
          author: Maybe<Pick<Actor, 'login'>>
          onBehalfOf: { nodes: Maybe<Maybe<Pick<Team, 'combinedSlug'>>[]> }
        }
      >[]
    >
  }>
}

export type SameAuthorData = {
  search: {
    nodes: (ReviewedNode &
      Pick<PullRequest, 'number'> & {
        url: string
        files: Maybe<{ nodes: { path: string }[] }>
      })[]
  }
}

export type TeamReviewNode = ReviewedNode &
  Pick<PullRequest, 'number' | 'title' | 'body' | 'state' | 'isDraft'> & {
    url: string
    headRefOid: string
    author: Maybe<{ __typename: string } & Pick<Actor, 'login'>>
    baseRef: Maybe<{
      target: Maybe<
        Partial<Record<keyof typeof CODEOWNERS_PATHS, CodeownersFile>>
      >
    }>
  }

export type TeamReviewData = {
  repository: Maybe<{ pullRequest: Maybe<TeamReviewNode> }>
}
