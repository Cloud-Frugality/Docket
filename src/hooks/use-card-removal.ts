import { useCallback, useState } from 'react'

// Runs the delete first and only plays the exit animation once it succeeds,
// so a failed delete never makes the card vanish and come back.
//
// There's deliberately no timer clearing the id. CARD_EXIT holds its last
// frame, so the card stays faded out however long the refetch takes; a timer
// would make it pop back if the refetch were slow. A deleted id left in the
// set is harmless because its row never returns.
export function useCardRemoval() {
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set())

  const removeWithAnimation = useCallback(
    async (id: string, run: () => Promise<unknown> | unknown) => {
      try {
        await run()
      } catch {
        // The caller handles the error; the card just stays put.
        return
      }
      setRemovingIds((prev) => new Set(prev).add(id))
    },
    [],
  )

  return { removingIds, removeWithAnimation }
}
