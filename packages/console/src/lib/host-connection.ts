import { createAtom, type Atom } from '@tanstack/react-store'

export type HostConnection = 'connecting' | 'open' | 'reconnecting' | 'lost'

export type HostConnectionAtom = Atom<HostConnection>

export const createHostConnection = (): HostConnectionAtom => {
  return createAtom<HostConnection>('connecting')
}
