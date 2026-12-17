import React from 'react'
import { useApp, type App } from '@modelcontextprotocol/ext-apps/react'
import { useQuery } from '@tanstack/react-query'
import {
  BoardGrid,
  type WorkerLinkProps
} from '#/components/board/board-column.tsx'
import {
  BoardDoneColumn,
  DoneCard
} from '#/components/board/board-done-column.tsx'
import {
  BoardProgressColumn,
  ProgressCard
} from '#/components/board/board-progress-column.tsx'
import { BoardQueueColumn } from '#/components/board/board-queue-column.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { WorkerPanelView } from '#/components/worker/worker-panel-view.tsx'
import { DONE_TASKS_SHOWN } from '#/constants/board.ts'
import {
  useHostColorScheme,
  useLinksThroughTheHost
} from '#/hooks/use-mcp-app-host.ts'
import { failureOf, shownOf, type Shown } from '#/lib/console-app-results.ts'
import { iconUrlOf } from '#/lib/worker-identities.ts'
import {
  showBoardQueryOpts,
  showWorkerQueryOpts
} from '#/queries/console-app.ts'
import type { Board } from '#/server/board-read.ts'
import type { WorkerPanel } from '#/server/worker-panel.ts'

const APP_INFO = { name: 'Workcell console', version: '1.0.0' }

const ShowContext = React.createContext<((shown: Shown) => void) | null>(null)

type AppWorkerLinkProps = WorkerLinkProps

const AppWorkerLink = ({ worker, className, children }: AppWorkerLinkProps) => {
  const show = React.use(ShowContext)

  return (
    <a
      href={`#${worker.threadId}`}
      dir="auto"
      className={className}
      onClick={(event) => {
        event.preventDefault()
        show?.({ view: 'worker', threadId: worker.threadId, panel: null })
      }}
    >
      {children}
    </a>
  )
}

const BoardLink = () => {
  const show = React.use(ShowContext)

  return (
    <a
      href="#board"
      className="link text-sm"
      onClick={(event) => {
        event.preventDefault()
        show?.({ view: 'board', board: null })
      }}
    >
      The board
    </a>
  )
}

type ReadFailureProps = {
  message: string
}

const ReadFailure = ({ message }: ReadFailureProps) => {
  return (
    <p role="alert" data-status="failed" className="text-sm text-status">
      {message}
    </p>
  )
}

const Loading = () => {
  return (
    <div aria-busy aria-label="Loading" className="flex flex-col gap-3">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-7 w-3/4" />
      <Skeleton className="h-24" />
    </div>
  )
}

type BoardViewProps = {
  board: Board
}

const BoardView = ({ board }: BoardViewProps) => {
  return (
    <div className="@container/main">
      <h1 className="sr-only">Board</h1>
      <BoardGrid>
        <BoardProgressColumn
          count={board.inProgress.length}
          capacity={board.capacity}
        >
          {board.inProgress.map((facts) => {
            return (
              <ProgressCard
                key={facts.worker.threadId}
                {...facts}
                marks={board.marks}
                chatMarks={board.chatMarks}
                iconUrl={iconUrlOf(board.workerIdentities, facts.worker.name)}
                WorkerLink={AppWorkerLink}
              />
            )
          })}
        </BoardProgressColumn>
        <BoardQueueColumn queue={board.queue} />
        <BoardDoneColumn
          count={board.done.length}
          totals={board.doneTotals}
          finishedDays={board.finishedDays}
        >
          {board.done.slice(0, DONE_TASKS_SHOWN).map((facts) => {
            return (
              <DoneCard
                key={facts.worker.threadId}
                worker={facts.worker}
                ticket={facts.ticket}
                iconUrl={iconUrlOf(board.workerIdentities, facts.worker.name)}
                WorkerLink={AppWorkerLink}
              />
            )
          })}
        </BoardDoneColumn>
      </BoardGrid>
    </div>
  )
}

type LiveBoardProps = {
  app: App
  initial: Board | null
}

const LiveBoard = ({ app, initial }: LiveBoardProps) => {
  const boardQuery = useQuery({
    ...showBoardQueryOpts(app),
    initialData: initial ?? undefined
  })

  if (boardQuery.isError || boardQuery.data === null) {
    return (
      <ReadFailure message="The host gave no board. It reads again in a few seconds." />
    )
  }

  return boardQuery.data === undefined ? (
    <Loading />
  ) : (
    <BoardView board={boardQuery.data} />
  )
}

type WorkerPanelReadProps = {
  app: App
  threadId: string
  initial: WorkerPanel | null
}

const WorkerPanelRead = ({ app, threadId, initial }: WorkerPanelReadProps) => {
  const panelQuery = useQuery({
    ...showWorkerQueryOpts(app, threadId),
    initialData: initial ?? undefined
  })

  if (panelQuery.isError || panelQuery.data === null) {
    return <ReadFailure message="The host no longer shows this worker." />
  }

  return panelQuery.data === undefined ? (
    <Loading />
  ) : (
    <WorkerPanelView panel={panelQuery.data} />
  )
}

type LiveWorkerPanelProps = WorkerPanelReadProps

const LiveWorkerPanel = ({ app, threadId, initial }: LiveWorkerPanelProps) => {
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Console">
        <BoardLink />
      </nav>
      <WorkerPanelRead app={app} threadId={threadId} initial={initial} />
    </div>
  )
}

export const ConsoleApp = () => {
  const [shown, setShown] = React.useState<Shown | null>(null)
  const [failure, setFailure] = React.useState<string | null>(null)
  const { app, error } = useApp({
    appInfo: APP_INFO,
    capabilities: {},
    onAppCreated: (created) => {
      created.addEventListener('toolresult', (result) => {
        const first = shownOf(result)
        setShown(first)
        setFailure(first === null ? failureOf(result) : null)
      })
    }
  })
  useHostColorScheme(app)
  useLinksThroughTheHost(app)

  if (error !== null || failure !== null) {
    return (
      <ReadFailure
        message={failure ?? `The console lost its client: ${error?.message}`}
      />
    )
  }

  if (app === null || shown === null) {
    return <Loading />
  }

  return (
    <ShowContext value={setShown}>
      {shown.view === 'board' ? (
        <LiveBoard app={app} initial={shown.board} />
      ) : (
        <LiveWorkerPanel
          app={app}
          threadId={shown.threadId}
          initial={shown.panel}
        />
      )}
    </ShowContext>
  )
}
