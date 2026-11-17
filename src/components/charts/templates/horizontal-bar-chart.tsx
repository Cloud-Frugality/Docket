import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { CHART_MARGIN, ChartCard } from '@/components/reports/chart-scaffolding'
import { seriesColor } from '@/lib/chart-palette'
import { PointTooltip, SeriesTooltipPanel, valueOf, type ChartFrameProps } from './frame'

/**
 * Horizontal bar: a ranked list read as bars, the category name on the left.
 * Bars take the front of CHART_SERIES in row order unless `colorOf` says
 * otherwise. Past `maxRows` the rest are dropped, so say so in the subtitle.
 */
export function HorizontalBarChartTemplate<R extends object, F = unknown>({
  data,
  categoryKey,
  valueKey,
  valueLabel,
  maxRows = 12,
  categoryWidth = 130,
  colorOf = (_row, i) => seriesColor(i),
  formatValue,
  tooltipFooter,
  renderTooltip,
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  categoryKey: string
  valueKey: string
  /** Names the value in the tooltip ("Hours"). */
  valueLabel: string
  maxRows?: number
  /** The category column's width, in px. */
  categoryWidth?: number
  colorOf?: (row: R, index: number) => string
  formatValue?: (value: number) => ReactNode
  tooltipFooter?: (point: R) => ReactNode
  renderTooltip?: (point: R, label: string) => ReactNode
}) {
  const rows = data.slice(0, maxRows)

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="rows" entrance="rise" empty={rows.length === 0}>
      <ChartContainer config={{ [valueKey]: { label: valueLabel } }} className="h-full w-full">
        <BarChart accessibilityLayer data={rows} layout="vertical" margin={CHART_MARGIN}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey={categoryKey} tickLine={false} axisLine={false} width={categoryWidth} tickMargin={8} />
          <ChartTooltip
            cursor={false}
            content={
              <PointTooltip<R>
                render={
                  renderTooltip ??
                  ((point) => (
                    <SeriesTooltipPanel
                      point={point}
                      label={String(valueOf(point, categoryKey))}
                      series={[{ key: valueKey, label: valueLabel }]}
                      formatValue={formatValue}
                      footer={tooltipFooter}
                      className="min-w-[180px]"
                    />
                  ))
                }
              />
            }
          />
          <Bar dataKey={valueKey} radius={2} barSize={18}>
            {rows.map((row, i) => (
              <Cell key={String(valueOf(row, categoryKey))} fill={colorOf(row, i)} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  )
}
