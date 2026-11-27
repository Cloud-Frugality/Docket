import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { ChartConfig } from '@/components/ui/chart'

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
