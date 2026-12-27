import { afterEach, vi } from 'vitest'

const unstubBeforeTheNextFileImports = () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
}

afterEach(unstubBeforeTheNextFileImports)
