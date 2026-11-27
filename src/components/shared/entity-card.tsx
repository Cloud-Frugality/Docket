import type { ComponentType } from 'react'
import { cn } from '@/lib/utils'

/**
 * A small action in a card's header, left of the select tick. It stops its
 * click reaching the card, since clicking the card body opens it.
 */
export function CardHeaderButton({
  icon: Icon,
  label,
  onClick,
  danger,
  expanded,
  disabled,
  iconClassName,
  className,
}: {
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  label: string
  onClick: () => void
  /** Hovers to the error tone. For Delete. */
  danger?: boolean
  /** For a control that opens something out, so screen readers hear the state. */
  expanded?: boolean
  /** Shown but unavailable. Use the label to say why, rather than hiding it. */
  disabled?: boolean
  /** For a glyph that turns with the state, e.g. a fold chevron. */
  iconClassName?: string
  /** For a state that needs to override the resting opacity. */
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      aria-expanded={expanded}
      className={cn(
        'flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-badge text-muted-foreground transition-all',
        // Faint at rest so a row of them doesn't compete with the card's name,
        // clearer when the card is hovered, full on the button itself. The !
        // is needed because group-hover and hover have the same specificity.
        // focus-visible matters because keyboard users never trigger hover.
        'opacity-20 group-hover:opacity-80 hover:opacity-100! focus-visible:opacity-100!',
        danger ? 'hover:text-error' : 'hover:text-foreground',
        // Disabled stays at the resting dimness.
        disabled && 'cursor-not-allowed opacity-20! hover:text-muted-foreground!',
        className,
      )}
    >
      {/* Drawn at the tick circle's diameter so the two look the same size. */}
      <Icon size={16} strokeWidth={1.5} className={iconClassName} />
    </button>
  )
}
