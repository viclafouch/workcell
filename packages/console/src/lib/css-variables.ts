import type React from 'react'

export type StyleWithVariables = React.CSSProperties &
  Record<`--${string}`, string | number | undefined>
