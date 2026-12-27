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
    // Written by TanStack Router
    'src/routeTree.gen.ts',
    // Written by the cn plugin of vite.config.ts
    'src/lib/cn-tables.ts'
  ],
  rules: {
    // The entry of the core loads the whole host, Docker included, into the bundle of the page
    'workcell-console/no-core-runtime-import': 'error',
    // The splitter of the sidebar is an <hr> that moves, which ARIA wants focusable
    'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: ['hr'] }],
    // The React Compiler memoizes the components
    'workcell-console/no-manual-memo': 'error',
    // The shadcn components carry the focus, the error and the size of the design system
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
      // These components wrap the raw elements for the others
      files: ['src/components/ui/**'],
      rules: {
        'react/forbid-elements': 'off'
      }
    },
    {
      // No element renders the same: a current page has no target, the items are <div>, and the spinner is an <svg>
      files: [
        'src/components/ui/breadcrumb.tsx',
        'src/components/ui/item.tsx',
        'src/components/ui/spinner.tsx'
      ],
      rules: {
        'jsx-a11y/prefer-tag-over-role': 'off'
      }
    },
    {
      // The React Compiler memoizes the value of this context
      files: ['src/components/ui/toggle-group.tsx'],
      rules: {
        'react/jsx-no-constructed-context-values': 'off'
      }
    },
    {
      // The width of the skeleton is drawn once, and nothing sets it again
      files: ['src/components/ui/sidebar-menu.tsx'],
      rules: {
        'react/hook-use-state': 'off'
      }
    },
    {
      // A code block scrolls, and the keyboard reaches it only with a tab stop
      files: ['src/components/ui/code-block.tsx'],
      rules: {
        'jsx-a11y/no-noninteractive-tabindex': [
          'error',
          { tags: ['hr', 'pre'] }
        ]
      }
    },
    {
      // The rule knows no focusable separator, the widget ARIA gives a splitter
      files: ['src/components/shell/sidebar-resizer.tsx'],
      rules: {
        'jsx-a11y/no-noninteractive-element-interactions': [
          'error',
          {
            hr: [
              'onPointerDown',
              'onPointerMove',
              'onPointerUp',
              'onPointerCancel',
              'onLostPointerCapture',
              'onKeyDown',
              'onDoubleClick'
            ]
          }
        ]
      }
    },
    {
      // The browser floor, the Baseline of 2024, has no Cookie Store API
      files: ['src/lib/cookie.ts'],
      rules: {
        'unicorn/no-document-cookie': 'off'
      }
    },
    {
      // The `#/` alias covers src/ alone, and this app takes two constants from the Vite config of the console
      files: ['mcp-app/**'],
      rules: {
        'import/no-relative-parent-imports': 'off'
      }
    },
    {
      // The CI sets the one variable it reads, and the app never sees it
      files: ['playwright.config.ts'],
      rules: {
        'node/no-process-env': 'off'
      }
    },
    {
      // These modules run in the host, and never reach the page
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
      // Sample data of the console, mostly literals: the limit of a test file suits it
      files: ['src/server/fixture*.ts'],
      rules: { 'max-lines': ['error', { max: 700 }] }
    }
  ]
})
