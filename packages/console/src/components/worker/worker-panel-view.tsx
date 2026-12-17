import {
  NoPullRequestNote,
  PullRequestReadView
} from '#/components/pull-request/pull-request-read-view.tsx'
import { PanelTab, PanelTabsList } from '#/components/tabs/panel-tabs.tsx'
import {
  NoTicketNote,
  TicketReadView
} from '#/components/ticket/ticket-read-view.tsx'
import { Tabs, TabsContent } from '#/components/ui/tabs.tsx'
import { pullRequestOfRead, ticketOfRead } from '#/lib/reads.ts'
import type { WorkerPanel } from '#/server/worker-panel.ts'
import { WorkerHeader } from './worker-header.tsx'

type WorkerPanelViewProps = {
  panel: WorkerPanel
}

export const WorkerPanelView = ({ panel }: WorkerPanelViewProps) => {
  const { worker, ticket, pullRequest, marks } = panel

  return (
    <article
      aria-label={`Worker ${worker.name}`}
      className="flex flex-col gap-5"
    >
      <header>
        <WorkerHeader
          worker={worker}
          ticket={ticketOfRead(ticket)}
          pullRequest={pullRequestOfRead(pullRequest)}
          marks={marks}
        />
      </header>
      <Tabs
        defaultValue={
          worker.pullRequest === undefined ? 'ticket' : 'pull-request'
        }
        className="flex flex-col gap-4"
      >
        <PanelTabsList label="Parts of the worker" variant="underline">
          <PanelTab value="ticket">Ticket</PanelTab>
          <PanelTab value="pull-request">Pull request</PanelTab>
        </PanelTabsList>
        <TabsContent value="ticket">
          {worker.subject === undefined ? (
            <NoTicketNote />
          ) : (
            <TicketReadView ticketKey={worker.subject} read={ticket} />
          )}
        </TabsContent>
        <TabsContent value="pull-request">
          {worker.pullRequest === undefined ? (
            <NoPullRequestNote branch={worker.branch} />
          ) : (
            <PullRequestReadView
              repository={worker.repository}
              url={worker.pullRequest}
              read={pullRequest}
            />
          )}
        </TabsContent>
      </Tabs>
    </article>
  )
}
