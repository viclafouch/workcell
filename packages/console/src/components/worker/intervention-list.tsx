import { useQuery } from '@tanstack/react-query'
import type { Intervention } from '@workcell/core'
import { Hint } from '#/components/status/hint.tsx'
import { PersonLine } from '#/components/ticket/person-line.tsx'
import { Badge } from '#/components/ui/badge.tsx'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemHeader
} from '#/components/ui/item.tsx'
import { formatDateTime } from '#/lib/dates.ts'
import { getChatPersonQueryOpts } from '#/queries/chat.ts'
import type { ChatPerson } from '#/server/console-context.ts'

const KIND_LABELS = {
  message: 'Message',
  answer: 'Answer',
  budget: 'Budget stop',
  approval: 'Approval',
  stop: 'Stop',
  commit: 'Commit by a person',
  merge: 'Merge by hand',
  takeover: 'Taken over'
} as const satisfies Record<Intervention['kind'], string>

const KIND_HINTS = {
  message: 'A person wrote to the worker.',
  answer: 'A person answered a question of the worker.',
  budget: 'A person answered when the worker reached its budget.',
  approval: 'A person allowed or refused a call of the worker.',
  stop: 'A person stopped the worker.',
  commit: 'A person pushed a commit to the pull request of the worker.',
  merge: 'A person merged the pull request in place of the worker.',
  takeover: 'A person took the work over and finished it by hand.'
} as const satisfies Record<Intervention['kind'], string>

type PersonNamed = (userId: string) => ChatPerson | undefined

type InterventionPersonProps = {
  userId: string
  chatThreadId: string | null
  personNamed: PersonNamed
}

const InterventionPerson = ({
  userId,
  chatThreadId,
  personNamed
}: InterventionPersonProps) => {
  const knownPerson = personNamed(userId)
  const personQuery = useQuery({
    ...getChatPersonQueryOpts(chatThreadId, userId),
    enabled: knownPerson === undefined
  })
  const person = knownPerson ?? personQuery.data

  return (
    <PersonLine name={person?.name ?? userId} avatarUrl={person?.avatarUrl} />
  )
}

type InterventionWhoProps = {
  intervention: Intervention
  chatThreadId: string | null
  personNamed: PersonNamed
}

const InterventionWho = ({
  intervention: { person, by },
  chatThreadId,
  personNamed
}: InterventionWhoProps) => {
  if (person !== undefined) {
    return <PersonLine name={person.name} avatarUrl={person.avatarUrl} />
  }

  return by === undefined ? null : (
    <InterventionPerson
      userId={by}
      chatThreadId={chatThreadId}
      personNamed={personNamed}
    />
  )
}

type InterventionListProps = {
  interventions: readonly Intervention[]
  chatThreadId: string | null
  personNamed: PersonNamed
}

export const InterventionList = ({
  interventions,
  chatThreadId,
  personNamed
}: InterventionListProps) => {
  if (interventions.length === 0) {
    return <p className="text-sm text-muted-foreground">Nobody stepped in.</p>
  }

  return (
    <ul aria-label="Interventions of a person" className="flex flex-col gap-3">
      {interventions.map((intervention) => {
        return (
          <Item key={intervention.id} render={<li />} variant="outline">
            <ItemHeader className="flex-wrap justify-start gap-2">
              <Hint label={KIND_HINTS[intervention.kind]}>
                <Badge variant="secondary">
                  {KIND_LABELS[intervention.kind]}
                </Badge>
              </Hint>
              <InterventionWho
                intervention={intervention}
                chatThreadId={chatThreadId}
                personNamed={personNamed}
              />
              <time
                dateTime={Temporal.Instant.fromEpochMilliseconds(
                  intervention.at
                ).toString()}
                className="ml-auto text-label text-muted-foreground"
              >
                {formatDateTime(intervention.at)}
              </time>
            </ItemHeader>
            {intervention.cause === undefined ? null : (
              <ItemContent>
                <ItemDescription
                  dir="auto"
                  className="line-clamp-3 wrap-anywhere"
                >
                  {intervention.cause}
                </ItemDescription>
              </ItemContent>
            )}
          </Item>
        )
      })}
    </ul>
  )
}
