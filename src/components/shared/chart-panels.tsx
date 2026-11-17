import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ChartConfig } from '@/components/ui/chart'

// Click-to-pin for the timeline charts. Clicking the same point again unpins
// it, and the pin clears when the data changes, since the row it holds may be gone.
export function usePinnedPoint<T>(data: readonly T[], keyOf: (point: T) => string) {
  const [pinned, setPinned] = useState<T | null>(null)

  useEffect(() => setPinned(null), [data])

  // Recharts hands the chart's onClick the hovered point's payload.
  const onClick = (state: unknown) => {
    const clicked = (state as { activePayload?: { payload: T }[] } | undefined)?.activePayload?.[0]?.payload
    if (clicked) setPinned((prev) => (prev && keyOf(prev) === keyOf(clicked) ? null : clicked))
  }

  return { pinned, onClick, close: () => setPinned(null) }
}

// Width stays with the caller, since each chart knows how wide its rows are.
export function TooltipPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    // shadow-overlay because Tailwind's default shadow is invisible on a dark ground.
    <div className={cn('rounded-card border border-border bg-card px-3 py-2 text-helper text-foreground shadow-overlay', className)}>
      {children}
    </div>
  )
}

type TooltipItem = {
  name?: string | number
  dataKey?: string | number
  value?: number | string
  color?: string
  payload?: Record<string, unknown>
}

// A drop-in for shadcn's ChartTooltipContent so every chart tooltip looks the
// same. `nameKey` reads the series name off the data row instead, for pie slices.
export function AppTooltipContent({
  active,
  payload,
  label,
  config,
  hideLabel = false,
  nameKey,
}: {
  active?: boolean
  payload?: TooltipItem[]
  label?: string | number
  config: ChartConfig
  hideLabel?: boolean
  nameKey?: string
}) {
  if (!active || !payload?.length) return null

  return (
    <TooltipPanel className="min-w-[160px]">
      {!hideLabel && label !== undefined && label !== '' && (
        <div className="mb-1 text-muted-foreground">{label}</div>
      )}
      <div className="flex flex-col gap-1">
        {payload.map((item, i) => {
          const key = String(
            (nameKey ? item.payload?.[nameKey] : undefined) ?? item.name ?? item.dataKey ?? '',
          )
          const display = config[key]?.label ?? key
          const colour =
            (item.payload?.fill as string | undefined) ?? item.color ?? config[key]?.color
          return (
            <div key={`${key}-${i}`} className="flex items-baseline justify-between gap-6">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
                <span className="truncate text-muted-foreground">{display}</span>
              </span>
              <span className="shrink-0 tabular-nums">{Number(item.value ?? 0).toLocaleString()}</span>
            </div>
          )
        })}
      </div>
    </TooltipPanel>
  )
}

// A pinned point's panel. It exists because a Recharts tooltip vanishes when
// the pointer leaves the plot, so it can't be scrolled or read at length.
// Tables that manage their own padding pass bodyClassName="".
export function PinnedPanel({
  title,
  meta,
  onClose,
  className,
  bodyClassName = 'px-3 py-2',
  children,
}: {
  title: ReactNode
  meta?: ReactNode
  onClose: () => void
  /** Width per chart. */
  className?: string
  bodyClassName?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'absolute top-0 right-0 z-20 flex max-h-full max-w-full flex-col rounded-card border border-border bg-card text-helper text-foreground shadow-overlay',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-3 py-2">
        <span>{title}</span>
        <div className="flex items-center gap-3">
          {meta}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className={cn('scrollbar-slim min-h-0 flex-1 overflow-y-auto', bodyClassName)}>{children}</div>
    </div>
  )
}
