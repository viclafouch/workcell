import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { fakeText } from '@tanstack/ai/testing'
import { createReviewSorter } from '#/pull-requests/review-sorter.ts'
import type {
  ApprovedPullRequest,
  TeamPullRequest
} from '#/pull-requests/team-review.ts'
import { FREE_MODEL_PRICING } from '#/testing/test-doubles.ts'

type RepeatParams = {
  approvedBefore?: readonly ApprovedPullRequest[]
  repeats?: string
}

const PAST_THE_PATCH_LIMIT = 60_001

const BLIND = {
  isRequest: true,
  kind: 'blind',
  repeats: 'none',
  summary: 'It bumps the SDK.',
  focus: 'Only the version moves.'
}

const OWNED_FILE = {
  path: 'package.json',
  isOwned: true,
  patch: '-"sdk": "1"\n+"sdk": "2"'
}

const PULL_REQUEST: TeamPullRequest = {
  key: '#7',
  title: 'Bump the SDK',
  url: 'https://github.com/acme/app/pull/7',
  description: 'A bump.',
  state: 'open',
  headCommit: 'a1b2c3',
  teamReview: 'awaited',
  files: [OWNED_FILE, { path: 'api/main.ts', isOwned: false }]
}

const APPROVED: ApprovedPullRequest = {
  key: '#3',
  url: 'https://github.com/acme/app/pull/3',
  approver: 'monalisa',
  files: [OWNED_FILE]
}

async function sortWithRules(
  pullRequest: TeamPullRequest,
  { approvedBefore = [], repeats = 'none' }: RepeatParams = {}
) {
  const directory = await mkdtemp(join(tmpdir(), 'review-sorter-'))
  onTestFinished(async () => {
    await rm(directory, { recursive: true })
  })
  const rules = join(directory, 'rules.md')
  await writeFile(rules, 'A bump of the SDK is blind.')
  const prompts: string[] = []
  const model = fakeText()
  model.setResponses([
    { text: '{"isRequest":true,"kind":"bli' },
    ({ request: call }) => {
      prompts.push(JSON.stringify([call.systemPrompts, call.messages]))

      return { text: JSON.stringify({ ...BLIND, repeats }) }
    }
  ])
  const verdict = await createReviewSorter({
    adapter: model,
    pricing: FREE_MODEL_PRICING,
    instructionFiles: [rules],
    neverBlind: ['**/AGENTS.md']
  })({
    threadId: 'chat:1',
    message: { author: 'Ada', text: 'approve please' },
    pullRequest,
    approvedBefore
  })

  return { verdict, prompt: prompts.join('\n') }
}

describe('the sorter of the review requests', () => {
  it('asks again after a malformed answer, with the rules of the project, the message, and the owned files only', async () => {
    const { verdict, prompt } = await sortWithRules(PULL_REQUEST)

    expect(verdict).toStrictEqual({
      isRequest: true,
      kind: 'blind',
      summary: BLIND.summary,
      focus: BLIND.focus,
      neverBlindPaths: []
    })
    expect(prompt).toContain('A bump of the SDK is blind.')
    expect(prompt).toContain('approve please')
    expect(prompt).toContain('sdk')
    expect(prompt).not.toContain('api/main.ts')
  })

  it.each([
    ['an owned file has no patch', { patch: undefined }],
    ['the team owns no file of it', { isOwned: false }],
    ['an owned file is one the team always reads', { path: 'app/AGENTS.md' }],
    [
      'the owned patches pass the limit',
      { patch: '+'.repeat(PAST_THE_PATCH_LIMIT) }
    ]
  ])(
    'calls for a review whatever the model says when %s',
    async (_, change) => {
      const { verdict } = await sortWithRules({
        ...PULL_REQUEST,
        files: [{ ...OWNED_FILE, ...change }]
      })

      expect(verdict.kind).toBe('review')
    }
  )

  it('shows the model what the team approved before, and gives back the one it repeats', async () => {
    const { verdict, prompt } = await sortWithRules(PULL_REQUEST, {
      approvedBefore: [APPROVED],
      repeats: '#3'
    })

    expect(prompt).toContain('#3')
    expect(verdict.repeated).toStrictEqual(APPROVED)
  })

  it('leaves out an approved pull request it cannot show whole', async () => {
    const { prompt } = await sortWithRules(PULL_REQUEST, {
      approvedBefore: [
        { ...APPROVED, files: [{ ...OWNED_FILE, patch: undefined }] }
      ]
    })

    expect(prompt).not.toContain('#3')
  })
})
