import React from 'react'
import { cn } from 'cn'
import { SidebarContext } from '#/components/ui/sidebar-context.ts'
import { SIDEBAR_STATE_COOKIE } from '#/constants/navigation.ts'
import { useIsMobile } from '#/hooks/use-mobile.ts'
import { writeCookie } from '#/lib/cookie.ts'
import type { StyleWithVariables } from '#/lib/css-variables.ts'

const ONE_WEEK_IN_SECONDS = 604_800
const SIDEBAR_KEYBOARD_SHORTCUT = 'b'

const WIDTH_STYLE: StyleWithVariables = {
  '--sidebar-width': '16rem',
  '--sidebar-width-icon': '3rem'
}

type SidebarProviderProps = React.ComponentProps<'div'> & {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export const SidebarProvider = ({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ...props
}: SidebarProviderProps) => {
  const isMobile = useIsMobile()
  const [isMobileOpen, setIsMobileOpen] = React.useState(false)
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const open = openProp ?? uncontrolledOpen

  const setOpen = (isNowOpen: boolean) => {
    if (setOpenProp) {
      setOpenProp(isNowOpen)
    } else {
      setUncontrolledOpen(isNowOpen)
    }

    writeCookie(
      `${SIDEBAR_STATE_COOKIE}=${isNowOpen}; path=/; max-age=${ONE_WEEK_IN_SECONDS}`
    )
  }

  const toggleSidebar = () => {
    if (isMobile) {
      setIsMobileOpen((wasOpen) => {
        return !wasOpen
      })
    } else {
      setOpen(!open)
    }
  }

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === SIDEBAR_KEYBOARD_SHORTCUT &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [toggleSidebar])

  return (
    <SidebarContext
      value={{
        state: open ? 'expanded' : 'collapsed',
        open,
        setOpen,
        isMobile,
        isMobileOpen,
        setIsMobileOpen,
        toggleSidebar
      }}
    >
      <div
        data-slot="sidebar-wrapper"
        style={{ ...WIDTH_STYLE, ...style }}
        className={cn(
          'group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar',
          className
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext>
  )
}
