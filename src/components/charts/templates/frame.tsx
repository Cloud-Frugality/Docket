import type { ReactNode } from 'react'
import type { ChartConfig } from '@/components/ui/chart'
import { TooltipPanel } from '@/components/shared/chart-panels'
import { Row, type CardFilter } from '@/components/reports/chart-scaffolding'

// The pieces every chart template shares. A template is a chart's look with
// the data taken out, so nothing under templates/ may import a data hook or a
// domain type.

/** The card half of every template: what the frame says, not what it draws.
 *  Passed straight through to ChartCard. */
export interface ChartFrameProps<F = unknown> {
  title: string
  subtitle: string
  /** The card's own filter popover. Omit for a chart with nothing to narrow. */
  filter?: CardFilter<F>
  /** Extra header icon-buttons, left of the filter icon. */
  actions?: ReactNode
  loading?: boolean
  /** Copy over the empty silhouette; the default is EmptyChart's own. */
  emptyMessage?: ReactNode
  className?: string
}

/** One plotted series. `color` is a token reference: a CHART_SERIES slot for
 *  an identity, a SERIES entry for a meaning (see chart-palette.ts). */
export interface ChartSeries {
  key: string
  label: string
  color: string
}

/** The ChartConfig a series list describes, so legends and tooltips agree. */
export function seriesConfig(series: { key: string; label: string; color?: string }[]): ChartConfig {
  return Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }]))
}

/** A row's value for a key, as the tooltips read it. */
export function valueOf(row: object, key: string): unknown {
  return (row as Record<string, unknown>)[key]
}

// Recharts clones its `content` element with the hovered payload; this unwraps
// the hovered row and hands it to a template's renderer.
export function PointTooltip<R>({
  active,
  payload,
  label,
  render,
}: {
  active?: boolean
  payload?: { payload: R }[]
  label?: string | number
  render: (point: R, label: string) => ReactNode
}) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return <>{render(point, String(label ?? ''))}</>
}

// The default tooltip body: the point's label, one Row per series, an optional
// footer under a rule (a total, a gap, a rate), and the pin hint when the chart
// pins on click. Series with no value at this point (a null half of a split
// line) are left out rather than shown as zero.
export function SeriesTooltipPanel<R extends object>({
  point,
  label,
  series,
  formatValue = (v) => v.toLocaleString(),
  footer,
  hint,
  className = 'w-[220px]',
}: {
  point: R
  label: string
  series: { key: string; label: string }[]
  formatValue?: (value: number) => ReactNode
  footer?: (point: R) => ReactNode
  hint?: string
  className?: string
}) {
  const extra = footer?.(point)
  return (
    <TooltipPanel className={className}>
      {label && <div className="mb-1 text-muted-foreground">{label}</div>}
      <div className="flex flex-col gap-1">
        {series.map((s) => {
          const value = valueOf(point, s.key)
          if (value === null || value === undefined) return null
          return <Row key={s.key} label={s.label} value={formatValue(Number(value))} />
        })}
        {extra && <div className="border-t border-border-subtle pt-1">{extra}</div>}
      </div>
      {hint && <div className="mt-2 text-muted-foreground">{hint}</div>}
    </TooltipPanel>
  )
}
