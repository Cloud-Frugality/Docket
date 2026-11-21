import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'

// Loading stand-ins for the cards. Each keeps the real card's chrome and
// labels and swaps only the values for shimmer, so nothing jumps when data lands.

/**
 * A skeleton without the shimmer, for an empty grid: shimmer would suggest
 * records are on the way. Pair it with an EmptyState over the top.
 */
export const GHOST_CARD = '[&_.shimmer-overlay]:hidden opacity-40'

export function Shimmer({ className }: { className?: string }) {
  return (
    <span className={cn('relative block overflow-hidden rounded-badge bg-muted opacity-70', className)}>
      <span className="shimmer-overlay absolute inset-0" />
    </span>
  )
}

// `delayMs` offsets the shimmer so a grid of skeletons sweeps across rather
// than flashing in unison.
export function Shell({
  children,
  delayMs = 0,
  className,
}: {
  children: React.ReactNode
  delayMs?: number
  className?: string
}) {
  return (
    <div
      style={{ '--shimmer-delay': `${delayMs}ms` } as React.CSSProperties}
      // Muted, so the real labels don't read as content that has already arrived.
      className={cn('flex flex-col gap-3 rounded-card border border-border bg-card p-4 text-muted-foreground', className)}
    >
      {children}
    </div>
  )
}

// `actions` is how many icon controls sit before the tick. Match the real card
// exactly, or the header re-flows when data lands.
export function SkeletonHeader({ actions = 0, subtitle }: { actions?: number; subtitle?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1.5">
        <Shimmer className="h-3 w-28" />
        {subtitle && <Shimmer className="h-2.5 w-16" />}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {Array.from({ length: actions }).map((_, i) => (
          <Shimmer key={i} className="size-4 rounded-badge" />
        ))}
        <Shimmer className="size-4 rounded-full" />
      </div>
    </div>
  )
}

// `bar={false}` for cells with no 0-100 reading.
export function SkeletonMetricCell({ label, bar = true }: { label: string; bar?: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-3 py-4">
      <Shimmer className="h-3.5 w-12" />
      {/* Keeps the bar's row even without a bar, so nothing shifts. */}
      {bar ? (
        <Shimmer className="h-1.5 w-full max-w-[88px] rounded-full" />
      ) : (
        <div aria-hidden className="h-1.5" />
      )}
      <span className="text-eyebrow leading-none tracking-wide uppercase">{label}</span>
    </div>
  )
}


/**
 * A card-shaped slot with a plus that opens the create form. It draws the
 * card's own skeleton so it matches the cards beside it. The plus sits outside
 * the dimmed layer so it stays full strength.
 */
export function AddCardSlot({
  label,
  onClick,
  render,
  transitionName,
}: {
  label: string
  onClick: () => void
  render: () => React.ReactNode
  /** Lets the slot animate with the cards beside it, as on EntityCard. */
  transitionName?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={transitionName ? { viewTransitionName: transitionName } : undefined}
      className="group relative block w-full cursor-pointer rounded-card text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="ghost-slot block transition-opacity group-hover:opacity-75">{render()}</span>
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <Plus size={28} strokeWidth={1.5} className="text-foreground" />
      </span>
    </button>
  )
}
