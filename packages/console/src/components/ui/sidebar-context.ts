import React from 'react'

type SidebarContextProps = {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean) => void
  isMobileOpen: boolean
  setIsMobileOpen: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

export const SidebarContext = React.createContext<SidebarContextProps | null>(
  null
)

export const useSidebar = () => {
  const context = React.useContext(SidebarContext)

  if (context === null) {
    throw new Error('useSidebar must be used within a SidebarProvider.')
  }

  return context
}
