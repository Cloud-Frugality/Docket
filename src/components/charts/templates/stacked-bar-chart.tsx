import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip } from '@/components/ui/chart'
import { CHART_MARGIN, ChartCard } from '@/components/reports/chart-scaffolding'
import {
  PointTooltip,
  SeriesTooltipPanel,
  seriesConfig,
  type ChartFrameProps,
  type ChartSeries,
} from './frame'

/**
 * Stacked bar: one column per category, a legend under it. Only the top
 * segment rounds its corners, so a column reads as one bar split. Two sides of
 * one outcome (won/lost) take the SERIES pair; other categories take the front
 * of CHART_SERIES.
 */
export function StackedBarChartTemplate<R extends object, F = unknown>({
  data,
  xKey,
  series,
  formatValue,
  allowDecimals = false,
  yAxisWidth = 28,
  tooltipFooter,
  renderTooltip,
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  xKey: string
  /** Bottom segment first. */
  series: ChartSeries[]
  formatValue?: (value: number) => ReactNode
  allowDecimals?: boolean
  yAxisWidth?: number
  tooltipFooter?: (point: R) => ReactNode
  renderTooltip?: (point: R, label: string) => ReactNode
}) {
  const config = seriesConfig(series)

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="bars" entrance="rise" empty={data.length === 0}>
      <ChartContainer config={config} className="h-full w-full">
        <BarChart accessibilityLayer data={data} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} />
          {/* interval 0: every category is named, none skipped for room. */}
          <XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} interval={0} />
          <YAxis tickLine={false} axisLine={false} allowDecimals={allowDecimals} width={yAxisWidth} />
          <ChartTooltip
            cursor={false}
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
                    />
                  ))
                }
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              stackId="stack"
              fill={s.color}
              radius={i === series.length - 1 ? [2, 2, 0, 0] : undefined}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </ChartCard>
  )
}
