import { RuleTester } from 'oxlint/plugins-dev'
import { describe, it } from 'vitest'
import { noCoreRuntimeImport } from '../no-core-runtime-import.ts'

// oxlint-disable-next-line typescript/strict-void-return -- the oxlint RuleTester docs assign the vitest describe as is
RuleTester.describe = describe
RuleTester.it = it

const ruleTester = new RuleTester({
  languageOptions: { parserOptions: { lang: 'tsx' } }
})

ruleTester.run('no-core-runtime-import', noCoreRuntimeImport, {
  valid: [
    {
      name: 'an inline type import of the core',
      code: "import { type WorkerView } from '@workcell/core'"
    }
  ],
  invalid: [
    {
      name: 'a value beside a type from the entry of the core',
      code: "import { createLiveRows, type QueueRow } from '@workcell/core'",
      errors: [{ messageId: 'coreRuntimeImport' }]
    }
  ]
})
