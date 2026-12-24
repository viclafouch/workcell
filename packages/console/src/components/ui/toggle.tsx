'use client'

import type { VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { toggleVariants } from '#/components/ui/toggle-variants.ts'

type ToggleProps = TogglePrimitive.Props & VariantProps<typeof toggleVariants>

const Toggle = ({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ToggleProps) => {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle }
