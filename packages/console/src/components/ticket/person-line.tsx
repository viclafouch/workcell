import { UserCheckIcon, UserIcon } from 'lucide-react'
import { Fact } from '#/components/facts/fact-list.tsx'
import { Avatar, AvatarFallback, AvatarImage } from '#/components/ui/avatar.tsx'

type PersonLineProps = {
  name: string
  avatarUrl?: string
}

export const PersonLine = ({ name, avatarUrl }: PersonLineProps) => {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-label text-muted-foreground">
      <Avatar size="sm" className="size-5 shrink-0">
        {avatarUrl === undefined ? null : (
          <AvatarImage src={avatarUrl} alt="" loading="lazy" />
        )}
        <AvatarFallback>
          <UserIcon aria-hidden className="size-3" />
        </AvatarFallback>
      </Avatar>
      <span dir="auto" className="truncate">
        {name}
      </span>
    </span>
  )
}

type AssigneesFactProps = {
  assignees: readonly PersonLineProps[]
}

export const AssigneesFact = ({ assignees }: AssigneesFactProps) => {
  return (
    <Fact
      title="Assignees"
      icon={UserCheckIcon}
      isEmpty={assignees.length === 0}
      empty="No one"
    >
      {assignees.map(({ name, avatarUrl }) => {
        return <PersonLine key={name} name={name} avatarUrl={avatarUrl} />
      })}
    </Fact>
  )
}
