import { defineConfig } from 'oxlint'
import {
  createNodeFilesOverride,
  imports,
  turbo,
  typescript,
  vitest,
  vitestSharedGraph
} from '@viclafouch/oxc-config'

export const workcellLint = defineConfig({
  extends: [typescript, turbo, vitest, vitestSharedGraph, imports],
  overrides: [createNodeFilesOverride(['**/*.{ts,tsx}'])]
})

type ImportBan = { message: string } & (
  | { name: string; importNames?: string[] }
  | { group: string[] }
)

export function modelProviderBans(message: string): ImportBan[] {
  return ['@tanstack/ai-anthropic', '@tanstack/ai-openai'].flatMap((name) => {
    return [
      { name, message },
      { group: [`${name}/*`], message }
    ]
  })
}

export function importRestrictions(bans: readonly ImportBan[]) {
  return (...allowed: readonly ImportBan[]) => {
    const inForce = bans.filter((ban) => {
      return !allowed.includes(ban)
    })
    const paths = inForce.filter((ban) => {
      return 'name' in ban
    })
    const patterns = inForce.filter((ban) => {
      return 'group' in ban
    })

    return ['error', { paths, patterns }] satisfies ['error', object]
  }
}
