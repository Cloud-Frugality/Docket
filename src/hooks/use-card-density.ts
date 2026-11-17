import { useCallback, useEffect, useState } from 'react'
import { prefStorage, subscribePreferencesApplied } from '@/lib/storage-consent'
import { foldTransition } from '@/lib/view-transition'

/**
 * Per-card fold state that survives a reload. It is kept as a preference
 * because it's about how the app looks to one person, not shared data.
 *
 * Rungs, in the order a click walks them:
 *   full    - everything.
 *   compact - the detail rows folded away, the figures still there.
 *   minimal - the header alone.
 */
export const CARD_FOLDS = ['full', 'compact', 'minimal'] as const
export type CardFold = (typeof CARD_FOLDS)[number]

export function nextFold(current: CardFold): CardFold {
  return current === 'full' ? 'compact' : current === 'compact' ? 'minimal' : 'full'
}

/**
 * The rung most of the cards on screen are at, for the grid's add-card slot.
 * It sits in a row with real cards, so matching the common case keeps the row
 * level. A tie goes to the fuller rung; no cards, to `fallback`.
 */
export function typicalFold<T extends CardFold>(folds: readonly T[], fallback: T): T {
  if (folds.length === 0) return fallback
  const counts = new Map<T, number>()
  for (const fold of folds) counts.set(fold, (counts.get(fold) ?? 0) + 1)
  let best = fallback
  let bestCount = 0
  for (const rung of CARD_FOLDS as readonly CardFold[]) {
    const count = counts.get(rung as T) ?? 0
    if (count > bestCount) {
      best = rung as T
      bestCount = count
    }
  }
  return best
}

function load(storageKey: string): Record<string, CardFold> {
  try {
    const raw = prefStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    // Only keep rungs this build knows, so a stale or hand-edited value can't
    // strand a card in a state nothing renders.
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, CardFold] => CARD_FOLDS.includes(entry[1] as CardFold),
      ),
    )
  } catch {
    // Storage blocked or malformed: everything opens full.
    return {}
  }
}

function save(storageKey: string, folds: Record<string, CardFold>) {
  try {
    prefStorage.setItem(storageKey, JSON.stringify(folds))
  } catch {
    // Unwritable storage still folds for this session; it just isn't remembered.
  }
}

/**
 * `foldOf(id)` for reading, `cycle(id)` for a card's own chevron, `setAll` for
 * the page-level control that puts every card on one rung.
 */
export function useCardFolds(storageKey: string) {
  const [folds, setFolds] = useState<Record<string, CardFold>>(() => load(storageKey))
  // The account's saved copy can arrive after mount.
  useEffect(() => subscribePreferencesApplied(() => setFolds(load(storageKey))), [storageKey])

  const cycle = useCallback(
    (id: string) => {
      foldTransition(() =>
        setFolds((prev) => {
          const next = { ...prev, [id]: nextFold(prev[id] ?? 'full') }
          save(storageKey, next)
          return next
        }),
      )
    },
    [storageKey],
  )

  const setAll = useCallback(
    (ids: string[], fold: CardFold) => {
      foldTransition(() =>
        setFolds((prev) => {
          const next = { ...prev }
          for (const id of ids) next[id] = fold
          save(storageKey, next)
          return next
        }),
      )
    },
    [storageKey],
  )

  const foldOf = useCallback((id: string): CardFold => folds[id] ?? 'full', [folds])

  /** A mixed set reads as 'full', so the first press of a fold-everything
   *  control always folds rather than surprising you by expanding. */
  const uniformFold = useCallback(
    (ids: string[]): CardFold =>
      ids.length > 0 && ids.every((id) => (folds[id] ?? 'full') === (folds[ids[0]] ?? 'full'))
        ? folds[ids[0]] ?? 'full'
        : 'full',
    [folds],
  )

  return { foldOf, cycle, setAll, uniformFold }
}
