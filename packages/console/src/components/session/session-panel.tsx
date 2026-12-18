import type React from 'react'
import { cn } from 'cn'
import type { SessionView } from '@tanstack/ai-harness/view'
import { shallow, useSelector } from '@tanstack/react-store'
import type { FeedbackPluginState, Intervention } from '@workcell/core'
import { ChatPlaceHeader } from '#/components/chat/chat-place-header.tsx'
import { FeedbackList } from '#/components/feedback/feedback-list.tsx'
import { PanelTab, PanelTabsList } from '#/components/tabs/panel-tabs.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { Tabs, TabsContent } from '#/components/ui/tabs.tsx'
import { InterventionList } from '#/components/worker/intervention-list.tsx'
import { useChatSpeakers } from '#/hooks/use-chat-speakers.ts'
import { useIsWideScreen } from '#/hooks/use-is-wide-screen.ts'
import { useSessionView } from '#/hooks/use-session-view.ts'
import { useWorkspaceActivity } from '#/hooks/use-workspace-activity.ts'
import { chatThreadOfMessages } from '#/lib/chat-input.ts'
import { pendingQuestionOf, withPendingQuestion } from '#/lib/live-turn.ts'
import { SANDBOX_SETUP_PLUGIN, setupRunsOf } from '#/lib/sandbox-setup.ts'
import { FEEDBACK_PLUGIN, TODOS_PLUGIN } from '#/lib/workspace-events.ts'
import type { HarnessName } from '#/server/console-context.ts'
import { BackgroundJobs } from './background-jobs.tsx'
import { ChangedFiles } from './changed-files.tsx'
import { PanelSection } from './panel-section.tsx'
import { PlanStep } from './plan-step.tsx'
import { SessionChat } from './session-chat.tsx'
import { SetupSteps } from './setup-steps.tsx'
import { WaitsForPeople } from './waits-for-people.tsx'
import { WholeDiff } from './whole-diff.tsx'

type SessionBodyProps = {
  view: SessionView
  harness: HarnessName
  threadId: string
  agentName?: string
  startedWorkers?: React.ReactNode
  ticket?: React.ReactNode
  pullRequest?: React.ReactNode
  interventions?: readonly Intervention[]
  chatThreadId?: string
}

const EMPTY_FEEDBACK: FeedbackPluginState['reports'] = []

const matchIsFeedbackState = (value: unknown): value is FeedbackPluginState => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'reports' in value &&
    Array.isArray(value.reports)
  )
}

type PaneProps = {
  value: string
  children: React.ReactNode
  className?: string
}

const Pane = ({ value, className, children }: PaneProps) => {
  return (
    <TabsContent value={value} className="flex min-h-0 flex-1 flex-col">
      <div
        className={cn(
          'relative min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4 scroll-fade-block',
          className
        )}
      >
        {children}
      </div>
    </TabsContent>
  )
}

type PaneEntry = {
  value: string
  label: string
  count?: number
  className?: string
  content: React.ReactNode
}

type ThreadTabsProps = {
  chat: React.ReactNode
  panes: readonly PaneEntry[]
}

const ThreadTabs = ({ chat, panes }: ThreadTabsProps) => {
  const isWide = useIsWideScreen()
  const tabs = (
    <Tabs
      defaultValue={isWide ? panes[0]?.value : 'chat'}
      className={cn('flex min-h-0 min-w-0 flex-col', !isWide && 'flex-1')}
    >
      <PanelTabsList
        label="Views of this thread"
        variant="segmented"
        className="min-w-0"
      >
        {isWide ? null : <PanelTab value="chat">Chat</PanelTab>}
        {panes.map(({ value, label, count }) => {
          return (
            <PanelTab key={value} value={value} count={count}>
              {label}
            </PanelTab>
          )
        })}
      </PanelTabsList>
      {isWide ? null : (
        <TabsContent value="chat" className="min-h-0 flex-1 pt-4">
          {chat}
        </TabsContent>
      )}
      {panes.map(({ value, className, content }) => {
        return (
          <Pane key={value} value={value} className={className}>
            {content}
          </Pane>
        )
      })}
    </Tabs>
  )

  return isWide ? (
    <div className="grid min-h-0 flex-1 gap-gutter grid-cols-panel">
      {chat}
      {tabs}
    </div>
  ) : (
    tabs
  )
}

const workerChatThreadOf = (
  messages: Parameters<typeof chatThreadOfMessages>[0],
  workerChatThreadId: string | undefined
) => {
  return chatThreadOfMessages(messages) ?? workerChatThreadId ?? null
}

const feedbackOf = (feedbackState: unknown) => {
  return matchIsFeedbackState(feedbackState)
    ? feedbackState.reports.toReversed()
    : EMPTY_FEEDBACK
}

type SessionChatHeaderProps = {
  speakers: ReturnType<typeof useChatSpeakers>
  chatThreadId: string | null
}

const SessionChatHeader = ({
  speakers,
  chatThreadId
}: SessionChatHeaderProps) => {
  const isUnknownPlace = speakers.isSettled && speakers.details === null

  if (speakers.chatMark === undefined || chatThreadId === null) {
    return null
  }

  return isUnknownPlace ? null : (
    <ChatPlaceHeader chatMark={speakers.chatMark} details={speakers.details} />
  )
}

type InterventionsSectionProps = Omit<
  React.ComponentProps<typeof InterventionList>,
  'interventions'
> & {
  interventions:
    | React.ComponentProps<typeof InterventionList>['interventions']
    | undefined
}

const InterventionsSection = ({
  interventions,
  ...props
}: InterventionsSectionProps) => {
  return interventions === undefined ? null : (
    <PanelSection title="Interventions">
      <InterventionList interventions={interventions} {...props} />
    </PanelSection>
  )
}

const SessionBody = ({
  view,
  harness,
  threadId,
  agentName,
  startedWorkers,
  ticket,
  pullRequest,
  interventions,
  chatThreadId: workerChatThreadId
}: SessionBodyProps) => {
  const {
    messages,
    todos,
    status,
    approvals,
    questions,
    feedbackState,
    setupState
  } = useSelector(
    view.store,
    (state) => {
      return {
        messages: state.messages,
        todos: state.plugins[TODOS_PLUGIN],
        status: state.status,
        approvals: state.approvals,
        questions: state.questions,
        feedbackState: state.plugins[FEEDBACK_PLUGIN],
        setupState: state.plugins[SANDBOX_SETUP_PLUGIN]
      }
    },
    { compare: shallow }
  )
  const isOrchestratorThread = harness === 'orchestrator'
  const chatThreadId = isOrchestratorThread
    ? threadId
    : workerChatThreadOf(messages, workerChatThreadId)
  const speakers = useChatSpeakers({ harness, chatThreadId, agentName })
  const feedback = feedbackOf(feedbackState)
  const { fileChanges, jobs } = useWorkspaceActivity(view)
  const isWorker = harness === 'worker'
  const isStreaming = status === 'running'
  const shownMessages = withPendingQuestion(
    messages,
    isOrchestratorThread
      ? pendingQuestionOf({
          messages,
          details: speakers.details,
          isRunning: isStreaming
        })
      : null
  )
  const chat = (
    <SessionChat
      messages={shownMessages}
      isStreaming={isStreaming}
      speakers={speakers}
      header={
        <SessionChatHeader speakers={speakers} chatThreadId={chatThreadId} />
      }
    />
  )
  const threadPanes: PaneEntry[] = isWorker
    ? [
        {
          value: 'work',
          label: 'Work',
          className: 'flex flex-col gap-8',
          content: (
            <>
              <PlanStep state={todos} />
              <InterventionsSection
                interventions={interventions}
                chatThreadId={chatThreadId}
                personNamed={speakers.personNamed}
              />
              <PanelSection title="Sandbox setup">
                <SetupSteps runs={setupRunsOf(setupState)} />
              </PanelSection>
              <PanelSection title="Background jobs">
                <BackgroundJobs jobs={jobs} />
              </PanelSection>
            </>
          )
        },
        {
          value: 'files',
          label: 'Files',
          count: fileChanges.length,
          className: 'flex flex-col gap-8',
          content: (
            <>
              <PanelSection title="Whole diff">
                <WholeDiff threadId={threadId} />
              </PanelSection>
              <PanelSection title="Changed in this visit">
                <ChangedFiles changes={fileChanges} />
              </PanelSection>
            </>
          )
        },
        { value: 'ticket', label: 'Ticket', content: ticket },
        { value: 'pull-request', label: 'Pull request', content: pullRequest }
      ]
    : [{ value: 'workers', label: 'Workers', content: startedWorkers }]
  const panes: PaneEntry[] = [
    ...threadPanes,
    {
      value: 'feedback',
      label: 'Feedback',
      content: <FeedbackList reports={feedback} showsThread={false} />
    }
  ]
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-gutter">
      <WaitsForPeople approvals={approvals} questions={questions} />
      <ThreadTabs chat={chat} panes={panes} />
    </div>
  )
}

const SKELETON_TURNS = ['w-2/3', 'w-5/6', 'w-1/2'] as const

const SessionSkeleton = () => {
  return (
    <div
      aria-busy
      aria-label="Loading the transcript"
      className="appear-when-slow grid min-h-0 flex-1 gap-gutter lg:grid-cols-panel"
    >
      <div className="flex flex-col gap-6 rounded-xl border bg-card p-4 sm:p-6">
        {SKELETON_TURNS.map((width) => {
          return (
            <div key={width} className="flex gap-3">
              <Skeleton className="size-8 shrink-0 rounded-md" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className={cn('h-4', width)} />
              </div>
            </div>
          )
        })}
      </div>
      <div className="hidden flex-col gap-4 lg:flex">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  )
}

type SessionPanelProps = {
  harness: HarnessName
  threadId: string
  isThreadActive: boolean
  header: React.ReactNode
  agentName?: string
  startedWorkers?: React.ReactNode
  ticket?: React.ReactNode
  pullRequest?: React.ReactNode
  interventions?: readonly Intervention[]
  chatThreadId?: string
}

export const SessionPanel = ({
  harness,
  threadId,
  isThreadActive,
  header,
  agentName,
  startedWorkers,
  ticket,
  pullRequest,
  interventions,
  chatThreadId
}: SessionPanelProps) => {
  const view = useSessionView({ harness, threadId, isThreadActive })

  return (
    <div className="mx-auto flex h-panel w-full max-w-panel flex-col gap-gutter p-gutter">
      <header className="flex shrink-0 flex-col gap-3">{header}</header>
      {view === null ? (
        <SessionSkeleton />
      ) : (
        <SessionBody
          view={view}
          harness={harness}
          threadId={threadId}
          agentName={agentName}
          startedWorkers={startedWorkers}
          ticket={ticket}
          pullRequest={pullRequest}
          interventions={interventions}
          chatThreadId={chatThreadId}
        />
      )}
    </div>
  )
}
