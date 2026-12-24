import { definePlugin } from '@oxlint/plugins'
import { noCoreRuntimeImport } from './no-core-runtime-import.ts'
import { noLinkAsButton } from './no-link-as-button.ts'
import { noManualMemo } from './no-manual-memo.ts'

export default definePlugin({
  meta: { name: 'workcell-console' },
  rules: {
    'no-core-runtime-import': noCoreRuntimeImport,
    'no-link-as-button': noLinkAsButton,
    'no-manual-memo': noManualMemo
  }
})
