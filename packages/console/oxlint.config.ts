import { defineConfig, type OxlintOverride } from 'oxlint'
import {
  hooks,
  jsxA11y,
  playwright,
  react,
  tanstackQuery,
  tanstackStart
} from '@viclafouch/oxc-config'
import { workcellLint } from '@workcell/oxlint-config'

const RAW_ELEMENTS_THAT_THE_SHADCN_COMPONENTS_WRAP = {
  files: ['src/components/ui/**'],
  rules: {
    'react/forbid-elements': 'off'
  }
} satisfies OxlintOverride

const ROLES_WITH_NO_ELEMENT_THAT_RENDERS_THE_SAME = {
  files: [
    'src/components/ui/breadcrumb.tsx',
    'src/components/ui/item.tsx',
    'src/components/ui/spinner.tsx'
  ],
  rules: {
    'jsx-a11y/prefer-tag-over-role': 'off'
  }
} satisfies OxlintOverride

const CONTEXT_VALUE_THAT_THE_REACT_COMPILER_MEMOIZES = {
  files: ['src/components/ui/toggle-group.tsx'],
  rules: {
    'react/jsx-no-constructed-context-values': 'off'
  }
} satisfies OxlintOverride

const RANDOM_WIDTH_DRAWN_ONCE_WITH_NO_SETTER = {
  files: ['src/components/ui/sidebar-menu.tsx'],
  rules: {
    'react/hook-use-state': 'off'
  }
} satisfies OxlintOverride

const CODE_BLOCK_THAT_SCROLLS_FROM_THE_KEYBOARD = {
  files: ['src/components/ui/code-block.tsx'],
  rules: {
    'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: ['hr', 'pre'] }]
  }
} satisfies OxlintOverride

const COOKIE_WRITE_WHILE_THE_BROWSER_FLOOR_LACKS_THE_COOKIE_STORE = {
  files: ['src/lib/cookie.ts'],
  rules: {
    'unicorn/no-document-cookie': 'off'
  }
} satisfies OxlintOverride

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
  ignorePatterns: ['src/routeTree.gen.ts', 'src/lib/cn-tables.ts'],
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
    RAW_ELEMENTS_THAT_THE_SHADCN_COMPONENTS_WRAP,
    ROLES_WITH_NO_ELEMENT_THAT_RENDERS_THE_SAME,
    CONTEXT_VALUE_THAT_THE_REACT_COMPILER_MEMOIZES,
    RANDOM_WIDTH_DRAWN_ONCE_WITH_NO_SETTER,
    CODE_BLOCK_THAT_SCROLLS_FROM_THE_KEYBOARD,
    COOKIE_WRITE_WHILE_THE_BROWSER_FLOOR_LACKS_THE_COOKIE_STORE,
    {
      files: ['src/server/fixture*.ts'],
      rules: { 'max-lines': ['error', { max: 700 }] }
    },
    {
      files: ['mcp-app/**'],
      rules: {
        'import/no-relative-parent-imports': 'off'
      }
    },
    {
      files: ['playwright.config.ts'],
      rules: {
        'node/no-process-env': 'off'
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
    }
  ]
})
