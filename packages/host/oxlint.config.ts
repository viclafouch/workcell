import { defineConfig } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

const ROOT_LOGGER_PATH = {
  name: 'pino',
  message:
    'Take the logger as a parameter, typed by the methods that the module calls. The distribution passes a child of the root logger that createLogger() of src/logger.ts makes.'
}

const MODEL_PROVIDER_MESSAGE =
  'Take a text adapter from createModels() of src/models/models.ts.'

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

const RESTRICTED_IMPORT_PATHS = [ROOT_LOGGER_PATH, ...MODEL_PROVIDER_PATHS]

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
      patterns: allowed.includes(MODEL_PROVIDER_PATTERN)
        ? []
        : [MODEL_PROVIDER_PATTERN]
    }
  ]
}

export default defineConfig({
  extends: [workcellLint],
  rules: {
    // One module makes the root logger, and one makes the model adapters
    'no-restricted-imports': restrictImportsExcept()
  },
  overrides: [
    {
      // The module that makes the root logger
      files: ['src/logger.ts'],
      rules: {
        'no-restricted-imports': restrictImportsExcept(ROOT_LOGGER_PATH)
      }
    },
    {
      // The module that makes the model adapters
      files: ['src/models/models.ts'],
      rules: {
        'no-restricted-imports': restrictImportsExcept(
          ...MODEL_PROVIDER_PATHS,
          MODEL_PROVIDER_PATTERN
        )
      }
    }
  ]
})
