import type { ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { CHART_MARGIN, ChartCard } from '@/components/reports/chart-scaffolding'
import {
  PointTooltip,
  SeriesTooltipPanel,
  seriesConfig,
  type ChartFrameProps,
  type ChartSeries,
} from './frame'

/** A horizontal threshold drawn across the plot: a budget, a ceiling, a target.
 *  Without a colour it is the muted dashed rule; with one, rule and label both
 *  wear it. */
export interface ChartReference {
  value: number
  label: string
  color?: string
  position?: 'insideTopLeft' | 'insideTopRight'
}

// The invisible series that carries the highest reference as data, so the Y
// domain always reaches every line. ReferenceLine's own ifOverflow="extendDomain"
// silently fails above dataMax, and a clipped threshold is an invisible warning.
const REFERENCE_CEILING = '__referenceCeiling'

/**
 * Line with reference lines: a cumulative curve read against dashed
 * thresholds. To show the part that hasn't happened yet, give past and future
 * their own keys (null outside their half, both set at the join) in the same
 * colour and mark the future `dashed`.
 */
export function LineReferenceChartTemplate<R extends object, F = unknown>({
  data,
  xKey,
  series,
  references,
  formatValue = (v) => v.toLocaleString(),
  tooltipFooter,
  renderTooltip,
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  xKey: string
  series: (ChartSeries & { dashed?: boolean })[]
  references: ChartReference[]
  /** Formats the Y ticks, the reference labels and the tooltip figures. */
  formatValue?: (value: number) => string
  tooltipFooter?: (point: R) => ReactNode
  renderTooltip?: (point: R, label: string) => ReactNode
}) {
  const config = seriesConfig(series)
  const ceiling = references.length > 0 ? Math.max(...references.map((r) => r.value)) : null
  const rows = ceiling === null ? data : data.map((row) => ({ ...row, [REFERENCE_CEILING]: ceiling }))
  // A single point has no line segment, so the dot is the only mark.
  const dot = data.length === 1 ? { r: 3 } : false

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="line" empty={data.length === 0}>
      <ChartContainer config={config} className="h-full w-full">
        <LineChart data={rows} margin={{ ...CHART_MARGIN, top: 6 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => formatValue(Number(v))} />
          {ceiling !== null && (
            <Line dataKey={REFERENCE_CEILING} stroke="none" dot={false} activeDot={false} legendType="none" />
          )}
          {references.map((ref) => (
            <ReferenceLine
              key={ref.label}
              y={ref.value}
              stroke={ref.color ?? 'var(--color-foreground-dim)'}
              strokeDasharray="4 4"
              label={{
                value: `${ref.label} ${formatValue(ref.value)}`,
                position: ref.position ?? 'insideTopLeft',
                fill: ref.color ?? 'var(--color-muted-foreground)',
                className: 'text-helper',
              }}
            />
          ))}
          <ChartTooltip
            content={
              <PointTooltip<R>
                render={
                  renderTooltip ??
                  ((point, label) => (
                    <SeriesTooltipPanel
                      point={point}
                      label={label}
                      series={series}
                      formatValue={formatValue}
                      footer={tooltipFooter}
                      className="w-[240px]"
                    />
                  ))
                }
              />
            }
            allowEscapeViewBox={{ x: false, y: true }}
            wrapperStyle={{ zIndex: 50 }}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              type="monotone"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '4 4' : undefined}
              dot={dot}
              activeDot={{ r: 4 }}
              connectNulls={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </ChartCard>
  )
}
