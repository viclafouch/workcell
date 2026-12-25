import { RuleTester } from 'oxlint/plugins-dev'
import { describe, it } from 'vitest'
import { noCoreRuntimeImport } from '../no-core-runtime-import.ts'
import { noLinkAsButton } from '../no-link-as-button.ts'

// oxlint-disable-next-line typescript/strict-void-return -- the oxlint RuleTester docs assign the vitest describe as is
RuleTester.describe = describe
RuleTester.it = it

const ruleTester = new RuleTester({
  languageOptions: { parserOptions: { lang: 'tsx' } }
})

ruleTester.run('no-link-as-button', noLinkAsButton, {
  valid: [
    {
      name: 'a non-native button that renders a span',
      code: 'const App = () => <Button nativeButton={false} render={<span />}>Play</Button>'
    },
    {
      name: 'a native button that renders a link',
      code: 'const App = () => <Button nativeButton render={<Link to="/" />}>Home</Button>'
    }
  ],
  invalid: [
    {
      name: 'a drawer close that renders a router link',
      code: 'const App = () => <DrawerClose nativeButton={false} render={<Link to="/settings" />}>Settings</DrawerClose>',
      errors: [{ messageId: 'linkAsButton', data: { element: 'Link' } }]
    }
  ]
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
