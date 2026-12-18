import { describe, expect, it } from 'vitest'
import { decideEgressRequest } from '@workcell/egress'
import {
  GITHUB_TOKEN_PLACEHOLDER,
  githubReadEgress,
  githubWorkerEgress
} from '#/sandbox/github-egress.ts'

const AUTHORIZATION = {
  authorization: `Basic ${btoa(`x-access-token:${GITHUB_TOKEN_PLACEHOLDER}`)}`
}

function push(repository: string) {
  return {
    method: 'POST',
    serverName: 'github.com',
    url: `/${repository}.git/git-receive-pack`,
    headers: { host: 'github.com', ...AUTHORIZATION }
  }
}

function fetchFrom(repository: string) {
  return { ...push(repository), url: `/${repository}.git/git-upload-pack` }
}

describe('the GitHub egress of a sandbox', () => {
  it('gives a worker the token to push its own repository and to call the API', () => {
    const egress = githubWorkerEgress('acme/app')

    expect(decideEgressRequest(egress, push('acme/app')).action).toBe('fill')
    expect(
      decideEgressRequest(egress, {
        method: 'GET',
        serverName: 'api.github.com',
        url: '/repos/acme/app/issues/12',
        headers: {
          host: 'api.github.com',
          authorization: `Bearer ${GITHUB_TOKEN_PLACEHOLDER}`
        }
      }).action
    ).toBe('fill')
    expect(decideEgressRequest(egress, push('acme/other')).action).toBe(
      'refuse'
    )
  })

  it('lets a read-only sandbox fetch its repositories, and push none', () => {
    const egress = githubReadEgress(['acme/app', 'acme/site'])

    expect(decideEgressRequest(egress, fetchFrom('acme/site')).action).toBe(
      'fill'
    )
    expect(decideEgressRequest(egress, push('acme/app')).action).toBe('refuse')
  })
})
