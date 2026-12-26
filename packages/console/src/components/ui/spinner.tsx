import { cn } from 'cn'
import { LoaderCircleIcon } from 'lucide-react'

type SpinnerProps = React.ComponentProps<'svg'>

const Spinner = ({ className, ...props }: SpinnerProps) => {
  return (
    <LoaderCircleIcon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  )
}

export { Spinner }
