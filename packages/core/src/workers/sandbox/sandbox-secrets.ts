import { resolveAllSecrets, type SandboxDefinition } from '@tanstack/ai-sandbox'

function secretEntriesOf(sandbox: SandboxDefinition) {
  const workspaceSecrets = sandbox.workspace?.secrets
  const source = sandbox.workspace?.source
  const cloneToken = source?.type === 'git' ? source.auth?.token : undefined

  return Object.entries({
    ...(workspaceSecrets === undefined
      ? {}
      : resolveAllSecrets(workspaceSecrets)),
    ...(cloneToken === undefined ? {} : { CLONE_TOKEN: cloneToken })
  })
}

export function leakedSecretsOf(sandbox: SandboxDefinition, content: string) {
  return secretEntriesOf(sandbox).flatMap(([name, value]) => {
    return value !== '' && content.includes(value) ? [name] : []
  })
}

export function secretValuesOf(sandbox: SandboxDefinition) {
  return secretEntriesOf(sandbox).map(([, value]) => {
    return value
  })
}
