import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { TooltipPanel } from '@/components/shared/chart-panels'
import { ChartCard, Row } from '@/components/reports/chart-scaffolding'
import { seriesColor } from '@/lib/chart-palette'
import { PointTooltip, type ChartFrameProps } from './frame'

/** One funnel step. `conversion` is the percentage of this step that went on
 *  to the next; null (or absent) on the last. */
export interface FunnelStage {
  label: string
  value: number
  conversion?: number | null
  /** Extra tooltip rows (a step's money, say) read beside the count. */
  details?: { label: string; value: ReactNode }[]
}

type FunnelPoint = FunnelStage & { color: string; nextLabel: string | null }

/**
 * Funnel: steps as horizontal bars, top step first, with the conversion to
 * the next step in the tooltip. One measure on the axis; a second belongs in
 * `details`. Each step takes the CHART_SERIES slot of its position, so its hue
 * matches any chart keyed on the same order.
 */
export function FunnelChartTemplate<F = unknown>({
  stages,
  valueLabel,
  labelWidth = 84,
  ...frame
}: ChartFrameProps<F> & {
  /** Top step first. */
  stages: FunnelStage[]
  /** Names the count in the tooltip ("Deals"). */
  valueLabel: string
  /** The step-name column's width, in px. */
  labelWidth?: number
}) {
  const data: FunnelPoint[] = stages.map((stage, i) => ({
    ...stage,
    color: seriesColor(i),
    nextLabel: stages[i + 1]?.label ?? null,
  }))

  return (
    <ChartCard
      {...frame}
      filter={frame.filter ?? null}
      shape="rows"
      entrance="rise"
      empty={!stages.some((s) => s.value > 0)}
    >
      <ChartContainer config={{ value: { label: valueLabel } }} className="h-full w-full">
        {/* right: 28 leaves room for the count printed past the longest bar. */}
        <BarChart accessibilityLayer data={data} layout="vertical" margin={{ left: 4, right: 28 }}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={labelWidth} tickMargin={8} />
          <ChartTooltip
            cursor={false}
            content={<PointTooltip<FunnelPoint> render={(point) => <FunnelTooltip point={point} valueLabel={valueLabel} />} />}
          />
          <Bar dataKey="value" radius={2} barSize={22}>
            {data.map((d) => (
              <Cell key={d.label} fill={d.color} />
            ))}
            {/* Selective direct labels: the count is the bar's own reading, so
                it sits at its end rather than forcing a hover. */}
            <LabelList dataKey="value" position="right" offset={8} className="fill-muted-foreground text-helper" />
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  )
}

function FunnelTooltip({ point, valueLabel }: { point: FunnelPoint; valueLabel: string }) {
  return (
    <TooltipPanel className="w-[220px]">
      <div className="mb-1 text-muted-foreground">{point.label}</div>
      <div className="flex flex-col gap-1">
        <Row label={valueLabel} value={point.value.toLocaleString()} />
        {point.details?.map((d) => <Row key={d.label} label={d.label} value={d.value} />)}
        {point.conversion != null && point.nextLabel && (
          <div className="flex items-baseline justify-between gap-6 border-t border-border-subtle pt-1">
            <span className="text-muted-foreground">To {point.nextLabel}</span>
            <span className="tabular-nums">{point.conversion}%</span>
          </div>
        )}
      </div>
    </TooltipPanel>
  )
}
