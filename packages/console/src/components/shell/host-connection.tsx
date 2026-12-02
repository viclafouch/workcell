import { useQuery } from '@tanstack/react-query'
import { StatusPill } from '#/components/status/status-pill.tsx'
import type { WorkerStatus } from '#/constants/worker-status.ts'
import {
  getHostConnectionQueryOpts,
  type HostConnection as Connection
} from '#/queries/host-status.ts'

const CONNECTION_STATUSES = {
  connecting: {
    tone: 'waiting',
    label: 'Connecting',
    hint: 'The page opens its stream to the host.'
  },
  open: {
    tone: 'success',
    label: 'Host connected',
    hint: 'The page hears each status change of the host, and refreshes the lists on its own.'
  },
  lost: {
    tone: 'failed',
    label: 'Host unreachable',
    hint: 'The page lost the host. It tries again on its own, and refreshes the lists once the host answers.'
  }
} as const satisfies Record<Connection, WorkerStatus>

const CONNECTIONS = [
  'connecting',
  'open',
  'lost'
] as const satisfies readonly Connection[]

export const HostConnection = () => {
  const connectionQuery = useQuery(getHostConnectionQueryOpts('worker'))
  const current = connectionQuery.data ?? 'connecting'

  return (
    <output className="grid justify-items-end [grid-template-areas:'pill'] *:[grid-area:pill]">
      {CONNECTIONS.map((connection) => {
        return connection === current ? (
          <StatusPill
            key={connection}
            status={CONNECTION_STATUSES[connection]}
          />
        ) : (
          <span key={connection} aria-hidden className="invisible">
            <StatusPill status={CONNECTION_STATUSES[connection]} />
          </span>
        )
      })}
    </output>
  )
}
