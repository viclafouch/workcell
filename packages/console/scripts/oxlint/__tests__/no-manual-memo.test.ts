import { RuleTester } from 'oxlint/plugins-dev'
import { describe } from 'vitest'
import { noManualMemo } from '../no-manual-memo.ts'
import { ruleCase } from './rule-case.ts'

// oxlint-disable-next-line typescript/strict-void-return -- the oxlint RuleTester docs assign the vitest describe as is
RuleTester.describe = describe
RuleTester.it = ruleCase

const ruleTester = new RuleTester({
  languageOptions: { parserOptions: { lang: 'tsx' } }
})

ruleTester.run('no-manual-memo', noManualMemo, {
  valid: [
    {
      name: 'another React hook',
      code: 'const App = () => { const [value] = React.useState(0); return <p>{value}</p> }'
    }
  ],
  invalid: [
    {
      name: 'React.useMemo',
      code: 'const App = ({ items }) => { const count = React.useMemo(() => items.length, [items]); return <p>{count}</p> }',
      errors: [{ messageId: 'manualMemo', data: { name: 'useMemo' } }]
    },
    {
      name: 'an imported useCallback',
      code: 'const App = () => { const onClick = useCallback(() => {}, []); return <p onClick={onClick} /> }',
      errors: [{ messageId: 'manualMemo', data: { name: 'useCallback' } }]
    }
  ]
})
