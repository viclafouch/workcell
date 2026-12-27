import {
  createHarnessHost,
  type HarnessHostOptions
} from '@tanstack/ai-harness'
import { createHarnessPersistence } from '@workcell/postgres'
import { personOfRequest, workcellAccess } from '#/host/access.ts'
import { acceptAllowedSenders } from '#/host/allowed-senders.ts'
import { readOnlyCredentials } from '#/host/read-only-credentials.ts'
import { toTanStackLogger } from '#/host/tanstack-logger.ts'
import { mcpPeople } from '#/mcp-server/mcp-server.ts'
import type { OpenWorkcellParams } from './options.ts'

type CreateWorkcellHostParams = Pick<
  OpenWorkcellParams,
  'senders' | 'mcp' | 'secrets' | 'logger'
> & {
  database: OpenWorkcellParams['store']['database']
  observability: HarnessHostOptions['observability']
}

export function createWorkcellHost({
  senders,
  mcp,
  secrets,
  database,
  logger,
  observability
}: CreateWorkcellHostParams) {
  const persistence = createHarnessPersistence({
    database,
    logger: logger.child({ module: 'store' })
  })
  const personOfToken = mcp === undefined ? undefined : mcpPeople(mcp, secrets)
  const host = createHarnessHost({
    access: workcellAccess({ ...senders, personOfToken }),
    acceptInput: acceptAllowedSenders(senders),
    observability,
    persistence,
    credentials: readOnlyCredentials(secrets),
    logger: toTanStackLogger(logger.child({ module: 'harness' }))
  })

  return {
    host,
    metadata: persistence.stores.metadata,
    personOf: (request: Request) => {
      return personOfRequest(request, personOfToken)
    }
  }
}
