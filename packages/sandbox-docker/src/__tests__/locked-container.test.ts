import { describe, expect, it } from 'vitest'
import { isLocked, isRoot, LOCKED_CONTAINER } from '#/locked-container.ts'

const LOCKED = {
  Config: { User: 'agent' },
  HostConfig: LOCKED_CONTAINER,
  Mounts: []
}

describe('the user of an image', () => {
  it.each([
    ['', true],
    ['root', true],
    ['0:0', true],
    ['root:root', true],
    ['agent', false],
    ['1000:1000', false]
  ])('"%s" is root: %s', (user, isRootUser) => {
    expect(isRoot(user)).toBe(isRootUser)
  })
})

describe('a container found after a host restart', () => {
  it('comes back when it holds every lock', () => {
    expect(isLocked(LOCKED)).toBe(true)
  })

  it.each([
    [
      'keeps its capabilities',
      { HostConfig: { ...LOCKED_CONTAINER, CapDrop: [] } }
    ],
    [
      'may gain a privilege',
      { HostConfig: { ...LOCKED_CONTAINER, SecurityOpt: [] } }
    ],
    [
      'has no cap on its processes',
      { HostConfig: { ...LOCKED_CONTAINER, PidsLimit: 0 } }
    ],
    ['shares a volume', { Mounts: [{ Name: 'project-store' }] }],
    ['runs as root', { Config: { User: '' } }]
  ])('is replaced when it %s', (_lock, change) => {
    expect(isLocked({ ...LOCKED, ...change })).toBe(false)
  })
})
