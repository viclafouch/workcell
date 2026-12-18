import { basename } from 'node:path/posix'
import Codeowners from 'codeowners'
import type {
  TeamPullRequestFile,
  TeamReviews,
  TeamReviewState
} from '@workcell/core'
import { dataOnNotFound, type GithubOctokit } from '#/api/github-octokit.ts'
import { stateOf } from '#/pull-requests/details-mapping.ts'
import { pullRequestRefOf } from '#/pull-requests/pull-request-url.ts'
import {
  SAME_AUTHOR_QUERY,
  TEAM_REVIEW_QUERY,
  type ReviewedNode,
  type SameAuthorData,
  type TeamReviewData,
  type TeamReviewNode
} from './team-review-query.ts'

const FILES_PAGE_SIZE = 100

const APPROVED_WINDOW = { days: 60 }

const APPROVED_COMPARED = 3

const SHARED_NAMES_SHARE = 0.5

const PULL_REQUEST_URLS = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/gu

type GithubTeamReviewsParams = { octokit: GithubOctokit; team: string }

function approverOf({ latestOpinionatedReviews }: ReviewedNode, team: string) {
  return (latestOpinionatedReviews?.nodes ?? []).find((review) => {
    return (
      review?.state === 'APPROVED' &&
      review.onBehalfOf.nodes?.some((behalf) => {
        return behalf?.combinedSlug === team
      }) === true
    )
  })?.author?.login
}

function ownedNames(files: readonly TeamPullRequestFile[]) {
  return new Set(
    files.flatMap(({ path, isOwned }) => {
      return isOwned ? [basename(path)] : []
    })
  )
}

type TeamReviewParams = {
  node: TeamReviewNode
  team: string
  files: readonly TeamPullRequestFile[]
}

function teamReviewOf({
  node,
  team,
  files
}: TeamReviewParams): TeamReviewState {
  const isOwner = files.some(({ isOwned }) => {
    return isOwned
  })

  if (!isOwner) {
    return 'not-needed'
  }

  return approverOf(node, team) === undefined ? 'awaited' : 'given'
}

function authorOf({ author }: TeamReviewNode) {
  return author?.__typename === 'Bot' ? `app/${author.login}` : author?.login
}

function ownersOf({ baseRef, url }: TeamReviewNode) {
  const file = Object.values(baseRef?.target ?? {}).find((found) => {
    return found !== null
  })?.object

  if (file?.isTruncated === true) {
    throw new Error(`GitHub cut the CODEOWNERS file of ${url}.`)
  }

  return Codeowners.parse(file?.text ?? '', { dialect: 'github' })
}

export function githubTeamReviews({
  octokit,
  team
}: GithubTeamReviewsParams): TeamReviews {
  const read: TeamReviews['read'] = async (url) => {
    const ref = pullRequestRefOf(url)

    if (ref === undefined) {
      return null
    }

    const { owner, repo, number } = ref
    const { repository } = await dataOnNotFound(
      octokit.graphql<TeamReviewData>(TEAM_REVIEW_QUERY, {
        owner,
        name: repo,
        number
      })
    )
    const node = repository?.pullRequest ?? null

    if (node === null) {
      return null
    }

    const owners = ownersOf(node)
    const changed = await octokit.paginate(
      'GET /repos/{owner}/{repo}/pulls/{pull_number}/files',
      { owner, repo, pull_number: number, per_page: FILES_PAGE_SIZE }
    )
    const files = changed.map(({ filename, previous_filename, patch }) => {
      return {
        path: filename,
        patch,
        isOwned: [filename, previous_filename ?? filename].some((path) => {
          return owners.getOwner(path).includes(`@${team}`)
        })
      }
    })

    return {
      key: `#${node.number}`,
      title: node.title,
      url: node.url,
      description: node.body,
      state: stateOf(node),
      headCommit: node.headRefOid,
      teamReview: teamReviewOf({ node, team, files }),
      author: authorOf(node),
      files
    }
  }

  return {
    urlsIn: (text) => {
      return [...new Set(text.match(PULL_REQUEST_URLS))]
    },
    read,
    approvedLike: async ({ url, author, files }) => {
      const ref = pullRequestRefOf(url)
      const names = ownedNames(files)

      if (ref === undefined || author === undefined || names.size === 0) {
        return []
      }

      const since = Temporal.Now.plainDateISO().subtract(APPROVED_WINDOW)
      const { search } = await octokit.graphql<SameAuthorData>(
        SAME_AUTHOR_QUERY,
        {
          search: `repo:${ref.owner}/${ref.repo} is:pr author:${author} updated:>=${since.toString()} sort:updated-desc`
        }
      )
      const alike = search.nodes
        .flatMap((node) => {
          const approver = approverOf(node, team)
          const others = new Set(
            (node.files?.nodes ?? []).map(({ path }) => {
              return basename(path)
            })
          )
          const shared = names.intersection(others).size / names.size

          return node.url === url ||
            approver === undefined ||
            shared < SHARED_NAMES_SHARE
            ? []
            : [{ url: node.url, approver, shared }]
        })
        .toSorted((first, second) => {
          return second.shared - first.shared
        })
        .slice(0, APPROVED_COMPARED)
      const approved = await Promise.all(
        alike.map(async ({ url: approvedUrl, approver }) => {
          const pullRequest = await read(approvedUrl)

          return pullRequest === null
            ? []
            : [
                {
                  key: pullRequest.key,
                  url: approvedUrl,
                  files: pullRequest.files,
                  approver
                }
              ]
        })
      )

      return approved.flat()
    },
    approve: async ({ url, headCommit }) => {
      const ref = pullRequestRefOf(url)

      if (ref === undefined) {
        throw new Error(`${url} names no GitHub pull request.`)
      }

      await octokit.request(
        'POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews',
        {
          owner: ref.owner,
          repo: ref.repo,
          pull_number: ref.number,
          commit_id: headCommit,
          event: 'APPROVE',
          request: { retries: 0 }
        }
      )
    }
  }
}
