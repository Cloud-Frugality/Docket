import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CardFold } from '@/hooks/use-card-density'
import { FieldRow } from '@/components/shared/field-row'
import { MetricsBand } from '@/components/shared/metrics-band'
import { tr } from '@/lib/terms'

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

function SkeletonStatus() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Shimmer className="size-2.5 rounded-full" />
      <Shimmer className="h-2.5 w-12" />
    </span>
  )
}

function SkeletonFooterStrip({ firstWidth }: { firstWidth: string }) {
  return (
    <div className="-mx-4 -mt-3 -mb-4 grid min-h-8 grid-cols-3 items-center bg-surface-raised py-2 text-label">
      <span className="flex justify-center px-2">
        <Shimmer className={cn('h-2.5', firstWidth)} />
      </span>
      <span className="flex items-center justify-center gap-1.5 px-2">
        <Shimmer className="size-4 rounded-[3px]" />
        <Shimmer className="h-2.5 w-6" />
      </span>
      <span className="flex justify-center px-2">
        <SkeletonStatus />
      </span>
    </div>
  )
}

export function ClientCardSkeleton({ delayMs }: { delayMs?: number }) {
  return (
    <Shell delayMs={delayMs}>
      <SkeletonHeader actions={3} />
      <div className="-mx-4 -mb-3 flex min-h-8 items-center border-t border-border bg-surface-raised px-4 py-2 text-label">
        <Shimmer className="h-2.5 w-32" />
      </div>
      <MetricsBand>
        <SkeletonMetricCell label={tr('Engagements')} />
      </MetricsBand>
      <SkeletonFooterStrip firstWidth="w-16" />
    </Shell>
  )
}

/** `withClient` adds the Client row for cards that show one. */
export function EngagementCardSkeleton({
  delayMs,
  withClient = false,
  fold = 'full',
}: {
  delayMs?: number
  withClient?: boolean
  /** Match the real cards' fold so the add card lines up. */
  fold?: CardFold
}) {
  return (
    <Shell delayMs={delayMs}>
      <SkeletonHeader actions={3} />
      <div
        className={cn(
          '-mx-4 flex min-h-8 items-center border-t border-border bg-surface-raised px-4 py-2 text-label',
          fold === 'minimal' ? '-mb-4' : 'border-b',
        )}
      >
        <Shimmer className="h-2.5 w-32" />
      </div>
      {fold !== 'minimal' && (
      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        {withClient && (
          <FieldRow label={tr('Client')} cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            <Shimmer className="h-2.5 w-28" />
          </FieldRow>
        )}
        <FieldRow label="Team" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <Shimmer className="h-2.5 w-24" />
        </FieldRow>
        <FieldRow label="Duration" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <Shimmer className="h-2.5 w-36" />
        </FieldRow>
        {/* The parent already has the negative margins. */}
        <div className="grid min-h-8 grid-cols-3 items-center bg-surface-raised py-2">
          <span className="flex justify-center px-2">
            <Shimmer className="h-2.5 w-8" />
          </span>
          <span className="flex items-center justify-center gap-1.5 px-2">
            <Shimmer className="size-4 rounded-[3px]" />
            <Shimmer className="h-2.5 w-6" />
          </span>
          <span className="flex justify-center px-2">
            <SkeletonStatus />
          </span>
        </div>
      </div>
      )}
    </Shell>
  )
}


function SkeletonFieldRow({ label, valueWidth }: { label: string; valueWidth: string }) {
  return (
    <FieldRow label={label} cols="grid-cols-[96px_1fr]" align="left" dense labelClassName="whitespace-nowrap" valueClassName="bg-card pl-4">
      <Shimmer className={cn('h-2.5', valueWidth)} />
    </FieldRow>
  )
}

export function PersonCardSkeleton({ className }: { className?: string }) {
  return (
    <Shell className={className}>
      <SkeletonHeader actions={3} />
      <div className="-mx-4 flex min-h-8 items-center border-y border-border bg-surface-raised px-4 py-2 text-label">
        <Shimmer className="h-2.5 w-32" />
      </div>
      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        <SkeletonFieldRow label="Role" valueWidth="w-20" />
        <SkeletonFieldRow label="Last Active" valueWidth="w-16" />
        <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
          <span className="flex justify-center px-2">
            <Shimmer className="h-2.5 w-10" />
          </span>
          <span className="flex justify-center px-2">
            <SkeletonStatus />
          </span>
        </div>
      </div>
    </Shell>
  )
}

export function TeamCardSkeleton({ className }: { className?: string }) {
  return (
    <Shell className={className}>
      <SkeletonHeader actions={3} />
      <div className="-mx-4 flex min-h-8 items-center border-y border-border bg-surface-raised px-4 py-2 text-label">
        <Shimmer className="h-2.5 w-32" />
      </div>
      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        <SkeletonFieldRow label="Members" valueWidth="w-8" />
        <SkeletonFieldRow label="Created" valueWidth="w-16" />
        <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
          <span className="flex justify-center px-2">
            <Shimmer className="h-2.5 w-10" />
          </span>
          <span className="flex justify-center px-2">
            <SkeletonStatus />
          </span>
        </div>
      </div>
    </Shell>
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
