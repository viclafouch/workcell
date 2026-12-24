import { cn } from 'cn'
import { Loader2Icon } from 'lucide-react'

type SpinnerProps = React.ComponentProps<'svg'>

const Spinner = ({ className, ...props }: SpinnerProps) => {
  return (
    <Loader2Icon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  )
}

export { Spinner }
