import { describe, expect, it } from 'vitest'
import { openSlackChat, useSlackApi } from '#/__tests__/test-doubles.ts'
import { chatThreadContexts } from '#/console/chat-thread-contexts.ts'

const GRACE = 'U_GRACE'

const GRACE_AVATAR = 'https://avatars.example.com/grace-192.png'

const GRACE_INFO = {
  ok: true,
  user: {
    id: GRACE,
    name: 'grace',
    real_name: 'Grace Hopper',
    profile: { display_name: 'grace', image_192: GRACE_AVATAR }
  }
}

describe('a person of the console chat', () => {
  const slackApi = useSlackApi()

  it('names a person who never wrote in the thread, with the face the chat gives', async () => {
    slackApi.answer('users.info', GRACE_INFO)
    await using slackChat = openSlackChat()

    const person = await chatThreadContexts(slackChat.slack).person(GRACE)

    expect(person).toStrictEqual({
      userId: GRACE,
      name: 'Grace Hopper',
      avatarUrl: GRACE_AVATAR
    })
  })

  it('reads each person from the chat once', async () => {
    slackApi.answer('users.info', GRACE_INFO)
    await using slackChat = openSlackChat()
    const { person } = chatThreadContexts(slackChat.slack)

    await Promise.all([person(GRACE), person(GRACE)])
    await person(GRACE)

    expect(slackApi.writes('users.info')).toHaveLength(1)
  })

  it('gives no person when the chat refuses the id, and asks again the next time', async () => {
    slackApi.answer('users.info', { ok: false, error: 'user_not_found' })
    await using slackChat = openSlackChat()
    const { person } = chatThreadContexts(slackChat.slack)

    expect(await person('octo-reviewer')).toBeNull()
    expect(await person('octo-reviewer')).toBeNull()
    expect(slackApi.writes('users.info')).toHaveLength(2)
  })
})
