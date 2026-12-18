import {
  LinearError,
  LinearGraphQLClient,
  LinearSdk,
  parseLinearError,
  RatelimitedLinearError
} from '@linear/sdk'
import { AsyncRetryer, RateLimiter } from '@tanstack/pacer'
import { linearFetch, type LinearAuth } from './linear-auth.ts'

const LINEAR_GRAPHQL_URL = 'https://api.linear.app/graphql'

const REQUESTS_PER_MINUTE = 40

const WINDOW_MS = 60_000

const REQUEST_TIMEOUT_MS = 30_000

const MAX_ATTEMPTS = 4

const MAX_RETRY_WAIT_MS = 30_000

const UNNAMED_RATE_LIMIT_WAIT_MS = 60_000

const MS_PER_SECOND = 1000

const FIRST_SERVER_ERROR_STATUS = 500

function matchIsTransient(error: Error | undefined) {
  return (
    error instanceof LinearError &&
    (error.status === undefined || error.status >= FIRST_SERVER_ERROR_STATUS)
  )
}

function rateLimitWaitMs({
  retryAfter,
  requestsRemaining,
  requestsResetAt,
  complexityRemaining,
  complexityResetAt
}: RatelimitedLinearError) {
  if (retryAfter !== undefined) {
    return retryAfter * MS_PER_SECOND
  }

  const resets = [
    requestsRemaining === 0 ? requestsResetAt : undefined,
    complexityRemaining === 0 ? complexityResetAt : undefined
  ].filter((reset) => {
    return reset !== undefined
  })

  return resets.length === 0
    ? UNNAMED_RATE_LIMIT_WAIT_MS
    : Math.max(...resets) - Temporal.Now.instant().epochMilliseconds
}

export function openLinear(auth: LinearAuth) {
  const requests = new RateLimiter(() => {}, {
    limit: REQUESTS_PER_MINUTE,
    window: WINDOW_MS,
    windowType: 'sliding'
  })
  const retryers = new Set<{ abort: () => void }>()
  let rateLimitedUntil = Temporal.Instant.fromEpochMilliseconds(0)

  const authorizedFetch = linearFetch(auth)
  const graphql = new LinearGraphQLClient(LINEAR_GRAPHQL_URL, {
    fetch: async (url, init) => {
      return authorizedFetch(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    }
  })

  const rateLimitError = () => {
    return new Error(
      `Linear rate limits the Linear intake until ${rateLimitedUntil.toString({ smallestUnit: 'millisecond' })}. The call did not run.`
    )
  }

  const callLinear = async <Data>(
    document: string,
    variables?: Record<string, unknown>
  ): Promise<Data> => {
    if (
      Temporal.Instant.compare(Temporal.Now.instant(), rateLimitedUntil) < 0
    ) {
      throw rateLimitError()
    }

    if (!requests.maybeExecute()) {
      throw new Error(
        `The budget of the Linear intake is ${REQUESTS_PER_MINUTE} Linear requests a minute: the next request can run in ${Math.ceil(requests.getMsUntilNextWindow() / MS_PER_SECOND)} s. The call did not run.`
      )
    }

    const retryer = new AsyncRetryer(
      async () => {
        try {
          return await graphql.request<Data, Record<string, unknown>>(
            document,
            variables
          )
        } catch (error) {
          throw parseLinearError(Error.isError(error) ? error : undefined)
        }
      },
      {
        maxAttempts: ({ store }) => {
          const { lastError } = store.state

          return lastError === undefined || matchIsTransient(lastError)
            ? MAX_ATTEMPTS
            : 1
        },
        maxWait: MAX_RETRY_WAIT_MS,
        jitter: 0.2,
        throwOnError: true
      }
    )
    retryers.add(retryer)

    try {
      const answer = await retryer.execute()

      if (answer === undefined) {
        throw new Error('The Linear intake stopped before Linear answered.')
      }

      return answer
    } catch (error) {
      if (error instanceof RatelimitedLinearError) {
        rateLimitedUntil = Temporal.Now.instant().add({
          milliseconds: Math.max(Math.ceil(rateLimitWaitMs(error)), 0)
        })
        throw rateLimitError()
      }

      throw error
    } finally {
      retryers.delete(retryer)
    }
  }

  const linear = new LinearSdk(callLinear)

  return {
    callLinear,
    linear,
    authorizedFetch,
    [Symbol.dispose]: () => {
      for (const retryer of retryers) {
        retryer.abort()
      }

      retryers.clear()
      requests.reset()
    }
  }
}

export type LinearConnection = ReturnType<typeof openLinear>
