import { defineConfig } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

const ROOT_LOGGER_PATH = {
  name: 'pino',
  message:
    'Take the logger as a parameter, typed by the methods that the module calls. The distribution passes a child of its root logger.'
}

const MODEL_PROVIDER_MESSAGE =
  'Take a text adapter as an option of openWorkcell(). The distribution picks the model.'

const MODEL_PROVIDER_PATHS = [
  '@tanstack/ai-anthropic',
  '@tanstack/ai-openai'
].map((name) => {
  return { name, message: MODEL_PROVIDER_MESSAGE }
})

const MODEL_PROVIDER_PATTERN = {
  group: ['@tanstack/ai-anthropic/*', '@tanstack/ai-openai/*'],
  message: MODEL_PROVIDER_MESSAGE
}

const LOCAL_SANDBOX_PATH = {
  name: '@tanstack/ai-sandbox-local-process',
  message:
    'Take a sandbox from createHostFreeProvider() or createHostFreeSandbox() of src/testing/host-free-sandbox.ts. Its HOME holds no login of the host, so a command that a rule lets through never reaches GitHub.'
}

const SHARED_RETRYER_PATH = {
  name: '@tanstack/pacer',
  importNames: ['asyncRetry'],
  message:
    'asyncRetry shares one retryer, and a second call aborts the first one. Make one AsyncRetryer per call.'
}

const SHARED_RESULT_LIMITER_PATH = {
  name: '@tanstack/pacer',
  importNames: ['AsyncRateLimiter', 'asyncRateLimit'],
  message:
    'AsyncRateLimiter returns the last result of any call, and its retries pass the budget. Gate each HTTP call with a RateLimiter, and make one AsyncRetryer per call. It counts each retry in the budget, and gives each call its own answer.'
}

const MEMORY_PERSISTENCE_PATH = {
  name: '@tanstack/ai-persistence',
  importNames: ['memoryPersistence', 'memoryLogStore'],
  message:
    'A memory store loses every thread on a restart. Take createHarnessPersistence() of @workcell/postgres. A test can use memoryPersistence().'
}

const RESTRICTED_IMPORT_PATHS = [
  ROOT_LOGGER_PATH,
  ...MODEL_PROVIDER_PATHS,
  LOCAL_SANDBOX_PATH,
  SHARED_RETRYER_PATH,
  SHARED_RESULT_LIMITER_PATH,
  MEMORY_PERSISTENCE_PATH
]

type RestrictedImportsRule = [
  'error',
  {
    paths: typeof RESTRICTED_IMPORT_PATHS
    patterns: (typeof MODEL_PROVIDER_PATTERN)[]
  }
]

function restrictImportsExcept(
  ...allowed: readonly object[]
): RestrictedImportsRule {
  return [
    'error',
    {
      paths: RESTRICTED_IMPORT_PATHS.filter((path) => {
        return !allowed.includes(path)
      }),
      patterns: [MODEL_PROVIDER_PATTERN]
    }
  ]
}

export default defineConfig({
  extends: [workcellLint],
  rules: {
    // The core takes these from its distribution or its own wrappers. The message of each ban says what to use
    'no-restricted-imports': restrictImportsExcept()
  },
  overrides: [
    {
      // A test loses its threads at the end, which is what it wants
      files: ['src/**/*.test.ts'],
      plugins: ['vitest'],
      rules: {
        'no-restricted-imports': restrictImportsExcept(MEMORY_PERSISTENCE_PATH)
      }
    },
    {
      // This module makes the local sandbox safe for the others
      files: ['src/testing/host-free-sandbox.ts'],
      rules: {
        'no-restricted-imports': restrictImportsExcept(LOCAL_SANDBOX_PATH)
      }
    },
    {
      // These helpers serve the tests, and keep nothing after them
      files: ['src/testing/tool-call.ts', 'src/testing/library-question.ts'],
      rules: {
        'no-restricted-imports': restrictImportsExcept(MEMORY_PERSISTENCE_PATH)
      }
    }
  ]
})
