import type { RefObject } from 'react'

/** What the Settings footer can do to the panel on show. */
export interface PanelActions {
  save: () => void
  cancel: () => void
}

/** A settings panel that saves: it says when it has changes, and the drawer's footer saves or drops them. */
export interface PanelProps {
  open: boolean
  onStateChange: (dirty: boolean, saving: boolean) => void
  actionsRef: RefObject<PanelActions | null>
}
