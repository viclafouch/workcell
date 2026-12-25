import { describe, expect, it } from 'vitest'
import {
  chatInputOf,
  chatThreadOfMessages,
  matchIsHostMessage
} from '../chat-input.ts'

describe('chatInputOf', () => {
  it('reads the chat thread and the input of a message sent from the chat', () => {
    expect(
      chatInputOf('user-chat:acme:C1:1700000000.000100:1700000000.000200')
    ).toStrictEqual({
      inputId: 'chat:acme:C1:1700000000.000100:1700000000.000200',
      threadId: 'acme:C1:1700000000.000100'
    })
  })
})

describe('chatThreadOfMessages', () => {
  it('finds the chat thread of the first message sent from a chat', () => {
    expect(
      chatThreadOfMessages([
        { id: 'user-task', role: 'user' },
        { id: 'reply', role: 'assistant' },
        {
          id: 'user-person:chat:acme:C1:1700000000.000100:1700000000.000300',
          role: 'user'
        }
      ])
    ).toBe('acme:C1:1700000000.000100')
  })
})

describe('matchIsHostMessage', () => {
  it('tells a wake of the host from a message a person sent', () => {
    expect(
      matchIsHostMessage('user-host:github:acme/app#42:red-check:head-1:lint')
    ).toBe(true)
    expect(
      matchIsHostMessage(
        'user-chat:acme:C1:1700000000.000100:1700000000.000200'
      )
    ).toBe(false)
  })
})
