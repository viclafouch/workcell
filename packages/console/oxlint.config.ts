import { defineConfig } from 'oxlint'
import {
  hooks,
  jsxA11y,
  playwright,
  react,
  tanstackQuery,
  tanstackStart
} from '@viclafouch/oxc-config'
import { workcellLint } from '@workcell/oxlint-config'

const FILES_RUN_BY_NODE = ['*.ts', 'e2e/**', 'scripts/**', 'mcp-app/**']

export default defineConfig({
  extends: [
    workcellLint,
    react,
    hooks,
    jsxA11y,
    tanstackQuery,
    tanstackStart,
    playwright
  ],
  jsPlugins: ['./scripts/oxlint/plugin.ts'],
  ignorePatterns: [
    'node_modules/**',
    'dist/**',
    '.tanstack/**',
    'src/routeTree.gen.ts',
    'src/lib/cn-tables.ts',
    'src/components/ui/**',
    'src/hooks/use-mobile.ts',
    '.claude/**'
  ],
  rules: {
    'workcell-console/no-core-runtime-import': 'error',
    'workcell-console/no-link-as-button': 'error',
    'workcell-console/no-manual-memo': 'error',
    'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: ['hr'] }],
    'react/forbid-elements': [
      'error',
      {
        forbid: [
          { element: 'input', message: 'Use the shadcn `Input`.' },
          { element: 'textarea', message: 'Use the shadcn `Textarea`.' },
          {
            element: 'select',
            message: 'Use the shadcn `NativeSelect` or `Select`.'
          },
          { element: 'button', message: 'Use the shadcn `Button`.' },
          { element: 'table', message: 'Use the shadcn `Table`.' }
        ]
      }
    ]
  },
  overrides: [
    {
      files: ['src/server/fixture*.ts'],
      rules: { 'max-lines': ['error', { max: 700 }] }
    },
    {
      files: FILES_RUN_BY_NODE,
      rules: {
        'import/no-relative-parent-imports': 'off'
      }
    },
    {
      files: [
        'src/server/serve-console.ts',
        'src/server/console-app.ts',
        'src/server/board-read.ts'
      ],
      rules: {
        'workcell-console/no-core-runtime-import': 'off'
      }
    },
    {
      files: ['playwright.config.ts'],
      rules: {
        'node/no-process-env': 'off',
        'turbo/no-undeclared-env-vars': ['error', { allowList: ['^CI$'] }]
      }
    },
    {
      files: ['scripts/oxlint/__tests__/**'],
      plugins: ['vitest'],
      rules: {
        'vitest/require-hook': [
          'error',
          { allowedFunctionCalls: ['ruleTester.run'] }
        ]
      }
    },
    {
      files: ['scripts/oxlint/plugin.ts'],
      rules: {
        'import/no-default-export': 'off'
      }
    }
  ]
})
