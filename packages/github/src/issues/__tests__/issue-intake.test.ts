import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import {
  failingWorkers,
  fakeGithub,
  network,
  nodeIdOf,
  openIntake,
  resetFakeGithub,
  workersWithCapacity
} from './fake-github-issues.ts'

const SITE_ISSUE = 12

describe('the GitHub issue intake', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })
  })

  beforeEach(resetFakeGithub)

  afterAll(() => {
    network.close()
  })

  it('starts the worker of an issue a starter labelled, on the repository of the issue, with the issue as its task', async () => {
    fakeGithub.issues = [{ repository: 'acme/site', number: SITE_ISSUE }]
    const { workers, started } = workersWithCapacity()
    const { intake } = openIntake(workers)

    await intake.pollOnce()

    expect(started).toStrictEqual([
      {
        starter: { id: 'ada' },
        repository: 'acme/site',
        task: 'Take the GitHub issue acme/site#12 "Fix the login" (https://github.com/acme/site/issues/12) to a pull request on acme/site.',
        subject: 'acme/site#12',
        inputId: nodeIdOf('acme/site', SITE_ISSUE)
      }
    ])
  })

  it('starts the worker of a labelled issue on the entry skill of the project, with the input the project builds from the issue', async () => {
    fakeGithub.issues = [{ repository: 'acme/site', number: SITE_ISSUE }]
    const { workers, started } = workersWithCapacity()
    const { intake } = openIntake(workers, {
      entrySkill: {
        skill: 'ops:start',
        input: ({ key }) => {
          return `${key} --unattended`
        }
      }
    })

    await intake.pollOnce()

    expect(started).toStrictEqual([
      {
        starter: { id: 'ada' },
        repository: 'acme/site',
        entrySkill: 'ops:start',
        task: 'acme/site#12 --unattended',
        subject: 'acme/site#12',
        inputId: nodeIdOf('acme/site', SITE_ISSUE)
      }
    ])
  })

  it('lists the labelled issues of every repository, oldest first, in the ticket shape, with no pull request', async () => {
    fakeGithub.issues = [
      {
        repository: 'acme/app',
        number: 7,
        createdAt: '2026-11-03T09:00:00Z',
        labels: ['agent-ready', 'bug'],
        assignees: ['grace']
      },
      { repository: 'acme/site', number: 2, createdAt: '2026-11-02T09:00:00Z' },
      {
        repository: 'acme/app',
        number: 8,
        createdAt: '2026-11-01T09:00:00Z',
        isPullRequest: true
      }
    ]
    const { intake } = openIntake(workersWithCapacity().workers)

    const queue = await intake.tracker.queue()

    expect(queue).toStrictEqual([
      {
        key: 'acme/site#2',
        title: 'Fix the login',
        url: 'https://github.com/acme/site/issues/2',
        state: { name: 'Open', category: 'open' },
        labels: [{ name: 'agent-ready', color: '#0e8a16' }],
        assignees: [],
        blocker: undefined
      },
      {
        key: 'acme/app#7',
        title: 'Fix the login',
        url: 'https://github.com/acme/app/issues/7',
        state: { name: 'Open', category: 'open' },
        labels: [
          { name: 'agent-ready', color: '#0e8a16' },
          { name: 'bug', color: '#0e8a16' }
        ],
        assignees: [{ name: 'grace', avatarUrl: 'https://avatars/grace' }],
        blocker: undefined
      }
    ])
    expect(intake.tracker.name).toBe('GitHub')
  })

  it('reads an issue by its key, with its description', async () => {
    fakeGithub.issues = [
      {
        repository: 'acme/app',
        number: 30,
        state: 'closed',
        body: 'The login button does nothing.\n\n* Make it log in.'
      },
      { repository: 'acme/app', number: 31, body: null }
    ]
    const { intake } = openIntake(workersWithCapacity().workers)

    await expect(intake.tracker.ticket('acme/app#30')).resolves.toStrictEqual({
      key: 'acme/app#30',
      title: 'Fix the login',
      url: 'https://github.com/acme/app/issues/30',
      state: { name: 'Closed', category: 'closed' },
      labels: [{ name: 'agent-ready', color: '#0e8a16' }],
      assignees: [],
      description: 'The login button does nothing.\n\n* Make it log in.'
    })
    await expect(intake.tracker.ticket('acme/app#31')).resolves.toMatchObject({
      description: ''
    })
  })

  it('answers no ticket for an unknown issue, a pull request, another repository or a subject that is no key', async () => {
    fakeGithub.issues = [
      { repository: 'acme/app', number: 40, isPullRequest: true }
    ]
    const { intake } = openIntake(workersWithCapacity().workers)

    await expect(intake.tracker.ticket('acme/app#404')).resolves.toBeNull()
    await expect(intake.tracker.ticket('acme/app#40')).resolves.toBeNull()
    await expect(intake.tracker.ticket('other/app#1')).resolves.toBeNull()
    await expect(intake.tracker.ticket('Fix the login')).resolves.toBeNull()
    expect(fakeGithub.requests).toStrictEqual([
      'issue acme/app#404',
      'issue acme/app#40'
    ])
  })

  it('runs as many workers as the capacity, and keeps the other issues in the queue', async () => {
    fakeGithub.issues = [
      { repository: 'acme/app', number: 1, createdAt: '2026-11-01T09:00:00Z' },
      { repository: 'acme/app', number: 2, createdAt: '2026-11-02T09:00:00Z' }
    ]
    const { workers, started } = workersWithCapacity(1)
    const { intake } = openIntake(workers)

    await expect(intake.pollOnce()).resolves.toBe('full')
    const queue = await intake.tracker.queue()

    expect(
      started.map(({ subject }) => {
        return subject
      })
    ).toStrictEqual(['acme/app#1'])
    expect(
      queue.map(({ key }) => {
        return key
      })
    ).toStrictEqual(['acme/app#2'])
  })

  it('polls once as soon as it starts, and stops cleanly', async () => {
    fakeGithub.issues = [{ repository: 'acme/app', number: 5 }]
    const { workers, started } = workersWithCapacity()
    const { intake } = openIntake(workers)

    {
      await using polling = intake.start()
      await vi.waitFor(() => {
        expect(started).toHaveLength(1)
      })
    }

    expect(fakeGithub.requests).toStrictEqual([
      'list acme/app',
      'list acme/site'
    ])
  })

  it('keeps in the queue an issue whose worker failed to start, with the cause', async () => {
    fakeGithub.issues = [{ repository: 'acme/app', number: 9 }]
    const { intake, lines } = openIntake(
      failingWorkers('The sandbox image is missing.')
    )

    await intake.pollOnce()
    const queue = await intake.tracker.queue()

    expect(
      queue.map(({ key, blocker }) => {
        return [key, blocker]
      })
    ).toStrictEqual([
      [
        'acme/app#9',
        'Its worker failed to start, and the host tries again at its next start: The sandbox image is missing.'
      ]
    ])
    expect(lines).toStrictEqual([
      'ticket not taken: it keeps its state, and the host tries it again at its next start {"ticket":"acme/app#9"} The sandbox image is missing.'
    ])
  })

  it('starts no second worker for the same issue after a host restart, and the issue it took leaves the queue', async () => {
    fakeGithub.issues = [
      { repository: 'acme/app', number: 1 },
      { repository: 'acme/app', number: 2, labelledBy: ['mallory'] }
    ]
    const { workers, started } = workersWithCapacity()

    await openIntake(workers).intake.pollOnce()
    const { intake: afterRestart } = openIntake(workers)
    await afterRestart.pollOnce({ withStarted: true })
    const queue = await afterRestart.tracker.queue()

    expect(
      started.map(({ subject }) => {
        return subject
      })
    ).toStrictEqual(['acme/app#1'])
    expect(
      queue.map(({ key }) => {
        return key
      })
    ).toStrictEqual(['acme/app#2'])
  })

  it('starts nothing for a label a person outside the starters added, and shows the cause in the queue', async () => {
    fakeGithub.issues = [
      { repository: 'acme/app', number: 3, labelledBy: ['mallory'] },
      { repository: 'acme/app', number: 4, labelledBy: ['mallory', 'Ada'] }
    ]
    const { workers, started } = workersWithCapacity()
    const { intake } = openIntake(workers)

    await intake.pollOnce()
    const queue = await intake.tracker.queue()

    expect(
      started.map(({ subject, starter }) => {
        return [subject, starter.id]
      })
    ).toStrictEqual([['acme/app#4', 'ada']])
    expect(
      queue.map(({ key, blocker }) => {
        return [key, blocker]
      })
    ).toStrictEqual([
      [
        'acme/app#3',
        'mallory added the label agent-ready, and only a starter can hand an issue over: ada.'
      ]
    ])
  })
})
