import type { ReactNode } from 'react'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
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

/** A stacked band. The defaults suit the subject band; a remainder band (free
 *  capacity) wants a low fill and a hairline. */
export interface AreaBand extends ChartSeries {
  fillOpacity?: number
  strokeWidth?: number
}

/**
 * Stacked area: bands stacked to a total, stepping week to week.
 * `renderPinned` turns on click-to-pin, as on the line template.
 */
export function StackedAreaChartTemplate<R extends object, F = unknown>({
  data,
  xKey,
  bands,
  curve = 'stepAfter',
  formatValue,
  yAxisWidth = 32,
  tooltipFooter,
  renderTooltip,
  renderPinned,
  pinHint = 'Click the chart to see more',
  ...frame
}: ChartFrameProps<F> & {
  data: R[]
  xKey: string
  /** Bottom band first. */
  bands: AreaBand[]
  curve?: 'stepAfter' | 'monotone' | 'linear'
  formatValue?: (value: number) => ReactNode
  yAxisWidth?: number
  tooltipFooter?: (point: R) => ReactNode
  renderTooltip?: (point: R, label: string) => ReactNode
  renderPinned?: (point: R, close: () => void) => ReactNode
  pinHint?: string
}) {
  const { pinned, onClick, close } = usePinnedPoint<R>(data, (p) => String(valueOf(p, xKey)))
  const config = seriesConfig(bands)

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="area" empty={data.length === 0}>
      <div className="relative h-full w-full">
        <ChartContainer config={config} className="h-full w-full">
          <AreaChart data={data} margin={{ ...CHART_MARGIN, top: 6 }} onClick={renderPinned ? onClick : undefined}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} width={yAxisWidth} allowDecimals={false} />
            <ChartTooltip
              content={
                <PointTooltip<R>
                  render={
                    renderTooltip ??
                    ((point, label) => (
                      <SeriesTooltipPanel
                        point={point}
                        label={label}
                        series={bands}
                        formatValue={formatValue}
                        footer={tooltipFooter}
                        hint={renderPinned ? pinHint : undefined}
                        className="w-[240px]"
                      />
                    ))
                  }
                />
              }
              allowEscapeViewBox={{ x: false, y: true }}
              wrapperStyle={{ zIndex: 50 }}
            />
            <ChartLegend content={<ChartLegendContent />} />
            {bands.map((band) => (
              <Area
                key={band.key}
                dataKey={band.key}
                stackId="stack"
                type={curve}
                stroke={band.color}
                fill={band.color}
                fillOpacity={band.fillOpacity ?? 0.55}
                strokeWidth={band.strokeWidth ?? 2}
              />
            ))}
          </AreaChart>
        </ChartContainer>
        {pinned && renderPinned?.(pinned, close)}
      </div>
    </ChartCard>
  )
}
