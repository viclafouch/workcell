import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const DOCS = globSync('**/*.md', {
  exclude: ['**/node_modules/**', '.tanstack-docs/**', '**/dist/**']
})

const RELATIVE_LINK = /\]\((?!https?:|mailto:|#)(?<target>[^)#\s]+)/gu

const brokenLinks = DOCS.flatMap((doc) => {
  return [...readFileSync(doc, 'utf8').matchAll(RELATIVE_LINK)].flatMap(
    ({ groups }) => {
      const target = groups?.target ?? ''

      return existsSync(join(dirname(doc), target))
        ? []
        : [`${doc} links to ${target}, which does not exist.`]
    }
  )
})

if (brokenLinks.length > 0) {
  process.stderr.write(`${brokenLinks.join('\n')}\n`)
  process.exitCode = 1
}
