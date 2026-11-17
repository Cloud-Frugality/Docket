import { useState } from 'react'

/**
 * A filter drawer edits a draft of the applied filters. Opening copies the
 * applied set in, so a drawer never reopens showing what was discarded;
 * closing without Apply just drops the draft.
 *
 * The Apply button closes the drawer itself, so `apply` only commits.
 */
export function useDraftFilters<T>(applied: T, setApplied: (next: T) => void, empty: T) {
  const [draft, setDraft] = useState<T>(applied)
  const [open, setOpenState] = useState(false)
  return {
    draft,
    setDraft,
    open,
    setOpen: (next: boolean) => {
      if (next) setDraft(applied)
      setOpenState(next)
    },
    clear: () => setDraft(empty),
    apply: () => setApplied(draft),
  }
}
