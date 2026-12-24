import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import {
  BROWSER_FLOOR_TARGETS,
  THEME_AWARE_CLASS_MERGE
} from '../vite.config.ts'

const PLAIN_MARKDOWN = {
  find: /^#\/components\/markdown\/chat-markdown\.tsx$/u,
  replacement: fileURLToPath(
    new URL(
      '../src/components/markdown/chat-markdown.plain.tsx',
      import.meta.url
    )
  )
}

export default defineConfig({
  root: import.meta.dirname,
  optimizeDeps: {
    entries: [fileURLToPath(new URL('../src/console-app.tsx', import.meta.url))]
  },
  resolve: {
    alias: [THEME_AWARE_CLASS_MERGE, PLAIN_MARKDOWN]
  },
  build: {
    target: BROWSER_FLOOR_TARGETS,
    outDir: fileURLToPath(new URL('../dist/mcp-app/', import.meta.url)),
    emptyOutDir: true,
    modulePreload: { polyfill: false }
  },
  plugins: [
    tailwindcss(),
    react({ compiler: { reportDiagnostics: true } }),
    viteSingleFile({ removeViteModuleLoader: true })
  ]
})
