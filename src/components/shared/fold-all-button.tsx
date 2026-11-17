import { UnfoldVertical } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import { nextFold, type CardFold } from '@/hooks/use-card-density'

/** What the next press does, keyed by the fold it moves to. */
export const CARD_FOLD_ACTION = {
  // One icon throughout. The label says what the press does.
  compact: { icon: UnfoldVertical, label: 'Collapse All' },
  minimal: { icon: UnfoldVertical, label: 'Minimise All' },
  full: { icon: UnfoldVertical, label: 'Expand All' },
} as const

const CARD_FOLD_LABELS = Object.values(CARD_FOLD_ACTION).map((action) => action.label)

/** Folds or unfolds every card at once. Renders nothing when there are no cards. */
export function FoldAllButton({
  ids,
  foldIds = ids,
  uniformFold,
  onSetAll,
  twoRung = false,
}: {
  /** The cards the filters leave. The label reads its state from these. */
  ids: string[]
  /** What a press folds, if wider than `ids`: include hidden and filtered-out
   *  cards so they come back at the same size as the rest. */
  foldIds?: string[]
  /** The fold they're all on, or the fallback when they differ. */
  uniformFold: (ids: string[]) => CardFold
  onSetAll: (ids: string[], fold: CardFold) => void
  /** Only full and collapsed, for cards where minimal is too small to be useful. */
  twoRung?: boolean
}) {
  if (ids.length === 0) return null
  const current = uniformFold(ids)
  const target = twoRung ? (current === 'full' ? 'compact' : 'full') : nextFold(current)
  const Icon = CARD_FOLD_ACTION[target].icon

  return (
    <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => onSetAll(foldIds, target)}>
      <Icon size={14} />
      {/* Every label stacked in one grid cell, the others invisible, so the
          button stays as wide as the longest and doesn't resize under the cursor. */}
      <span className="grid">
        {CARD_FOLD_LABELS.map((label) => (
          <span
            key={label}
            aria-hidden={label !== CARD_FOLD_ACTION[target].label || undefined}
            className={cn(
              'col-start-1 row-start-1 whitespace-nowrap',
              label !== CARD_FOLD_ACTION[target].label && 'invisible',
            )}
          >
            {label}
          </span>
        ))}
      </span>
    </Button>
  )
}
