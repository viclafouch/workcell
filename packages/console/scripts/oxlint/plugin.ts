import { definePlugin } from '@oxlint/plugins'
import { noCoreRuntimeImport } from './no-core-runtime-import.ts'
import { noManualMemo } from './no-manual-memo.ts'

export default definePlugin({
  meta: { name: 'workcell-console' },
  rules: {
    'no-core-runtime-import': noCoreRuntimeImport,
    'no-manual-memo': noManualMemo
  }
})
