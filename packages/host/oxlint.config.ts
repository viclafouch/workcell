import { defineConfig } from 'oxlint'
import {
  importRestrictions,
  modelProviderBans,
  workcellLint
} from '@workcell/oxlint-config'

const ROOT_LOGGER_PATH = {
  name: 'pino',
  message:
    'Take the logger as a parameter, typed by the methods that the module calls. The distribution passes a child of the root logger that createLogger() of src/logger.ts makes.'
}

const MODEL_PROVIDERS = modelProviderBans(
  'Take a text adapter from createModels() of src/models/models.ts.'
)

const restrictImportsExcept = importRestrictions([
  ROOT_LOGGER_PATH,
  ...MODEL_PROVIDERS
])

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
        'no-restricted-imports': restrictImportsExcept(...MODEL_PROVIDERS)
      }
    }
  ]
})
