import type { ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip } from '@/components/ui/chart'
import { CHART_MARGIN, ChartCard } from '@/components/reports/chart-scaffolding'
import { usePinnedPoint } from '@/components/shared/chart-panels'
import {
  PointTooltip,
  SeriesTooltipPanel,
  seriesConfig,
  valueOf,
  type ChartFrameProps,
  type ChartSeries,
} from './frame'

/**
 * Line: a few series over a category axis, one dot per point, a legend
 * underneath. `renderPinned` turns on click-to-pin, for when the tooltip gives
 * a number and the panel says what it is made of.
 */
export function LineChartTemplate<R extends object, F = unknown>({
  data,
  xKey,
  series,
  formatValue,
  yAxisWidth = 28,
  allowDecimals = false,
  tooltipFooter,
  renderTooltip,
  renderPinned,
  pinHint = 'Click the chart to see more',
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  /** The row field the X axis reads (its label). */
  xKey: string
  series: ChartSeries[]
  /** Formats tooltip figures. */
  formatValue?: (value: number) => ReactNode
  yAxisWidth?: number
  allowDecimals?: boolean
  /** Extra lines under the default tooltip's rule (a gap, a total). */
  tooltipFooter?: (point: R) => ReactNode
  /** Replaces the default tooltip body entirely. */
  renderTooltip?: (point: R, label: string) => ReactNode
  renderPinned?: (point: R, close: () => void) => ReactNode
  pinHint?: string
}) {
  const { pinned, onClick, close } = usePinnedPoint<R>(data, (p) => String(valueOf(p, xKey)))
  const config = seriesConfig(series)

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="line" empty={data.length === 0}>
      <div className="relative h-full w-full">
        <ChartContainer config={config} className="h-full w-full">
          <LineChart accessibilityLayer data={data} margin={CHART_MARGIN} onClick={renderPinned ? onClick : undefined}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} allowDecimals={allowDecimals} width={yAxisWidth} />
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
                        hint={renderPinned ? pinHint : undefined}
                      />
                    ))
                  }
                />
              }
              allowEscapeViewBox={{ x: false, y: true }}
              wrapperStyle={{ zIndex: 50 }}
            />
            <ChartLegend content={<ChartLegendContent />} />
            {series.map((s) => (
              <Line key={s.key} dataKey={s.key} type="monotone" stroke={s.color} strokeWidth={2} dot={{ r: 3 }} />
            ))}
          </LineChart>
        </ChartContainer>
        {pinned && renderPinned?.(pinned, close)}
      </div>
    </ChartCard>
  )
}
