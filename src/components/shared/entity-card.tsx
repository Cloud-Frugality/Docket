import { useRef, useState, type ComponentType, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { TickSelect } from '@/components/shared/tick-select'
import { DIM_CONTENT } from '@/lib/ui-classes'

// Cards rise in on mount and fade out when `exiting` is set. useCardRemoval
// only sets it once the delete succeeds, and holds it long enough for the exit
// to finish before the refetch unmounts the card.
const CARD_ENTER = 'card-enter'
const CARD_EXIT = 'animate-out fade-out-0 zoom-out-95 duration-200 ease-in fill-mode-forwards'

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

// The base card shell: header, metrics band, field rows, footer.
export function EntityCard({
  children,
  selected,
  onClick,
  onContextMenu,
  exiting,
  dimmed,
  className,
  transitionName,
  enterDelayMs,
}: {
  children: ReactNode
  selected?: boolean
  onClick?: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  exiting?: boolean
  /** Completed or disabled. Dimmed so live cards read first. */
  dimmed?: boolean
  className?: string
  /** View-transition name so a fold animates in place. Must be unique on the
   *  page, or the browser skips the animation. */
  transitionName?: string
  /** For cards added by infinite scroll, so they stagger from their own batch
   *  rather than from the top of the grid. */
  enterDelayMs?: number
}) {
  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      style={
        transitionName || enterDelayMs !== undefined
          ? {
              ...(transitionName ? { viewTransitionName: transitionName } : {}),
              ...(enterDelayMs !== undefined ? { animationDelay: `${enterDelayMs}ms` } : {}),
            }
          : undefined
      }
      className={cn(
        'group flex flex-col gap-3 rounded-card border bg-card p-4 text-card-foreground transition-colors',
        exiting ? CARD_EXIT : CARD_ENTER,
        selected ? 'border-primary' : 'border-border hover:border-muted-foreground/50',
        // Full strength on hover, so a dimmed card is still readable.
        dimmed && cn(DIM_CONTENT, 'hover:opacity-100'),
        onClick && 'cursor-pointer',
        className,
      )}
    >
      {children}
    </div>
  )
}

EntityCard.Header = function Header({
  title,
  subtitle,
  checked,
  onCheckedChange,
  leading,
  trailing,
}: {
  title: ReactNode
  subtitle?: ReactNode
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
  leading?: ReactNode
  // Rendered on the right, before the tick, e.g. a badge.
  trailing?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        {leading}
        <div className="min-w-0">
          {/* leading-tight because leading-none clips descenders under truncate. */}
          <div className="truncate text-body leading-tight tracking-card">{title}</div>
          {subtitle && <div className="truncate text-helper text-muted-foreground">{subtitle}</div>}
        </div>
      </div>
      {(trailing || onCheckedChange) && (
        <div className="flex shrink-0 items-center gap-2">
          {trailing}
          {onCheckedChange && (
            <TickSelect checked={checked === true} onSelect={() => onCheckedChange(checked !== true)} label="Select" />
          )}
        </div>
      )}
    </div>
  )
}

EntityCard.Metrics = function Metrics({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 divide-x divide-border rounded-md border border-border">{children}</div>
}

EntityCard.Metric = function Metric({ label, value, extra }: { label: string; value: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2">
      <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">{label}</span>
      <div className="flex items-center gap-2 text-body font-semibold">
        {value}
        {extra}
      </div>
    </div>
  )
}

EntityCard.Fields = function Fields({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1.5">{children}</div>
}

EntityCard.Field = function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // 96px fits the longest label, "Project Duration".
    <div className="grid grid-cols-[96px_1fr] items-center gap-2 text-label">
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

EntityCard.Footer = function Footer({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-between border-t border-border pt-2 text-helper text-muted-foreground">{children}</div>
}

/**
 * Delete or disable confirm state for a card. Read `shown`, not `confirm`, for
 * the heading: `confirm` clears before the close animation ends, which would
 * flash the other action's wording.
 */
export function useCardConfirm() {
  const [confirm, setConfirm] = useState<'delete' | 'disable' | null>(null)
  const last = useRef<'delete' | 'disable'>('delete')
  if (confirm) last.current = confirm
  return { confirm, setConfirm, shown: confirm ?? last.current }
}
