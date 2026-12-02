import { cn } from 'cn'
import { CpuIcon } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { listWorkerIdentitiesQueryOpts } from '#/queries/workers.ts'

const SIZES = {
  sm: 'size-6',
  md: 'size-8'
} as const

type WorkerAvatarProps = {
  name: string
  size?: keyof typeof SIZES
}

export const WorkerAvatar = ({ name, size = 'md' }: WorkerAvatarProps) => {
  const identitiesQuery = useQuery(listWorkerIdentitiesQueryOpts())
  const iconUrl = identitiesQuery.data?.find((identity) => {
    return identity.name === name
  })?.iconUrl

  if (iconUrl === undefined) {
    return (
      <span
        aria-hidden
        className={cn(
          'grid shrink-0 place-items-center rounded-md bg-muted text-muted-foreground [&>svg]:size-1/2',
          SIZES[size]
        )}
      >
        <CpuIcon />
      </span>
    )
  }

  return (
    <img
      src={iconUrl}
      alt=""
      loading="lazy"
      className={cn('shrink-0 rounded-md bg-muted object-cover', SIZES[size])}
    />
  )
}
