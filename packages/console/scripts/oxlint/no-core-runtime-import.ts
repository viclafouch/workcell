import { defineRule, type ESTree } from '@oxlint/plugins'

const CORE_ENTRY = '@workcell/core'

function matchIsTypeOnly(node: ESTree.ImportDeclaration) {
  return (
    node.importKind === 'type' ||
    node.specifiers.every((specifier) => {
      return (
        specifier.type === 'ImportSpecifier' && specifier.importKind === 'type'
      )
    })
  )
}

export const noCoreRuntimeImport = defineRule({
  meta: {
    type: 'problem',
    messages: {
      coreRuntimeImport:
        'Import a value of the core from a light subpath such as `@workcell/core/live`: its entry loads the whole host, Docker included, into the bundle of the page.'
    },
    schema: []
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value === CORE_ENTRY && !matchIsTypeOnly(node)) {
          context.report({ node, messageId: 'coreRuntimeImport' })
        }
      }
    }
  }
})
