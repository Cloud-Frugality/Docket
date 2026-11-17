import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { AppTooltipContent } from '@/components/shared/chart-panels'
import { CHART_MARGIN, ChartCard } from '@/components/reports/chart-scaffolding'
import { seriesColor } from '@/lib/chart-palette'
import { seriesConfig, type ChartFrameProps } from './frame'

/**
 * Area: soft translucent fills over a time axis, stacked by default so the top
 * edge is the period's total. Series are identities, so they take the front of
 * CHART_SERIES in order. No legend: the tooltip names every band.
 */
export function AreaChartTemplate<R extends object, F = unknown>({
  data,
  xKey,
  series,
  stacked = true,
  formatTick,
  yAxisWidth = 40,
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  xKey: string
  series: { key: string; label: string }[]
  stacked?: boolean
  /** Formats the X ticks (an ISO week start into "6 Oct", say). */
  formatTick?: (value: string) => string
  yAxisWidth?: number
}) {
  const coloured = series.map((s, i) => ({ ...s, color: seriesColor(i) }))
  const config = seriesConfig(coloured)

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="area" empty={data.length === 0}>
      <ChartContainer config={config} className="h-full w-full">
        <AreaChart accessibilityLayer data={data} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} tickFormatter={formatTick} />
          <YAxis tickLine={false} axisLine={false} width={yAxisWidth} />
          <ChartTooltip content={<AppTooltipContent config={config} />} />
          {coloured.map((s) => (
            <Area
              key={s.key}
              dataKey={s.key}
              stackId={stacked ? 'stack' : undefined}
              stroke={s.color}
              fill={s.color}
              fillOpacity={0.25}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    </ChartCard>
  )
}
