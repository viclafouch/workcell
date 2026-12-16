import { useLiveQuery } from '@tanstack/react-db'
import { useRouteContext } from '@tanstack/react-router'
import { useSelector } from '@tanstack/react-store'
import { StatusPill } from '#/components/status/status-pill.tsx'
import type { WorkerStatus } from '#/constants/worker-status.ts'
import type { HostConnection as Connection } from '#/lib/host-connection.ts'
import { workersCollection } from '#/stores/board.ts'

const CONNECTION_STATUSES = {
  connecting: {
    tone: 'waiting',
    label: 'Connecting',
    hint: 'The page opens its stream to the host.'
  },
  open: {
    tone: 'success',
    label: 'Host connected',
    hint: 'The page hears each change of the host as it happens.'
  },
  reconnecting: {
    tone: 'waiting',
    label: 'Reconnecting',
    hint: 'A stream from the host dropped. The page connects again and shows the work as it is now.'
  },
  lost: {
    tone: 'failed',
    label: 'Host unreachable',
    hint: 'The page lost the host. It tries again on its own, and shows the work again once the host answers.'
  }
} as const satisfies Record<Connection, WorkerStatus>

const CONNECTIONS = [
  'connecting',
  'open',
  'reconnecting',
  'lost'
] as const satisfies readonly Connection[]

export const HostConnection = () => {
  const { hostConnection } = useRouteContext({ from: '__root__' })
  const hostEvents = useSelector(hostConnection, (connection) => {
    return connection
  })
  const { isSyncError: isBoardLost } = useLiveQuery({
    query: (builder) => {
      return builder
        .from({ worker: workersCollection })
        .select(({ worker }) => {
          return { threadId: worker.threadId }
        })
    }
  })
  const current =
    hostEvents === 'open' && isBoardLost ? 'reconnecting' : hostEvents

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
