import { z } from 'zod'

export const LINEAR_TOKEN_URL = 'https://api.linear.app/oauth/token'

const LINEAR_AGENT_SCOPES = [
  'read',
  'write',
  'app:assignable',
  'app:mentionable'
]

const RENEW_BEFORE_EXPIRY_MS = 3_600_000

const MS_PER_SECOND = 1000

const UNAUTHORIZED = 401

export const LINEAR_APP_SECRET_NAMES = [
  'LINEAR_CLIENT_ID',
  'LINEAR_CLIENT_SECRET'
] as const

export type LinearAppCredentials = {
  clientId: string
  clientSecret: string
}

export type LinearAuth = string | LinearAppCredentials

const tokenSchema = z.object({
  access_token: z.string(),
  expires_in: z.number()
})

type AppToken = { authorization: string; renewAt: number }

function appAuthorization(
  { clientId, clientSecret }: LinearAppCredentials,
  timeoutMs: number
) {
  let token: Promise<AppToken> | null = null

  const requestToken = async (): Promise<AppToken> => {
    const answer = await fetch(LINEAR_TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope: LINEAR_AGENT_SCOPES.join(','),
        client_id: clientId,
        client_secret: clientSecret
      }),
      signal: AbortSignal.timeout(timeoutMs)
    })

    if (!answer.ok) {
      throw new Error(
        `Linear gave the app no token: it answered ${answer.status} to its client credentials.`
      )
    }

    const { access_token, expires_in } = tokenSchema.parse(await answer.json())

    return {
      authorization: `Bearer ${access_token}`,
      renewAt:
        Temporal.Now.instant().epochMilliseconds +
        expires_in * MS_PER_SECOND -
        RENEW_BEFORE_EXPIRY_MS
    }
  }

  const forget = (pending: Promise<AppToken>) => {
    if (token === pending) {
      token = null
    }
  }

  const authorization = async (): Promise<string> => {
    const pending = token ?? requestToken()
    token = pending

    try {
      const { authorization: current, renewAt } = await pending

      if (Temporal.Now.instant().epochMilliseconds < renewAt) {
        return current
      }
    } catch (error) {
      forget(pending)

      throw error
    }

    forget(pending)

    return authorization()
  }

  const renew = async (rejected: string) => {
    const pending = token
    const current = await pending?.catch(() => {
      return null
    })

    if (pending !== null && current?.authorization === rejected) {
      forget(pending)
    }
  }

  return { authorization, renew }
}

export function linearFetch(auth: LinearAuth, timeoutMs: number) {
  const send = async (
    url: string,
    init: RequestInit,
    authorization: string
  ) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', authorization)

    return fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    })
  }

  if (typeof auth === 'string') {
    return async (url: string, init: RequestInit) => {
      return send(url, init, auth)
    }
  }

  const app = appAuthorization(auth, timeoutMs)

  return async (url: string, init: RequestInit) => {
    const authorization = await app.authorization()
    const answer = await send(url, init, authorization)

    if (answer.status !== UNAUTHORIZED) {
      return answer
    }

    await app.renew(authorization)

    return send(url, init, await app.authorization())
  }
}
