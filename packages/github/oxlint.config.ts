import { defineConfig } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

export default defineConfig({
  extends: [workcellLint],
  rules: {
    'no-restricted-globals': [
      'error',
      {
        name: 'fetch',
        message:
          'Call GitHub through GithubOctokit: it carries the auth, the retries and the rate limits.'
      }
    ]
  },
  overrides: [
    {
      files: ['src/**/*.test.ts'],
      plugins: ['vitest'],
      rules: {
        'vitest/require-hook': [
          'error',
          { allowedFunctionCalls: ['serveGithubPerTest'] }
        ]
      }
    }
  ]
})
