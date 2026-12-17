import { cn } from 'cn'
import { CpuIcon } from 'lucide-react'

const SIZES = {
  sm: 'size-6',
  md: 'size-8'
} as const

type WorkerAvatarProps = {
  iconUrl: string | undefined
  size?: keyof typeof SIZES
}

export const WorkerAvatar = ({ iconUrl, size = 'md' }: WorkerAvatarProps) => {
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
