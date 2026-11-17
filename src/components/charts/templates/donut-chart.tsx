import { Cell, Label, Pie, PieChart } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { AppTooltipContent } from '@/components/shared/chart-panels'
import { ChartCard } from '@/components/reports/chart-scaffolding'
import { seriesColor } from '@/lib/chart-palette'
import { foldSmallest, OTHER_SLICE } from '@/lib/chart-math'
import type { ChartFrameProps } from './frame'

/**
 * Donut: shares of a whole, the total in the hole, a legend under it. The
 * ramp has eight hues, so past `maxSlices` the smallest fold into "Other",
 * which is muted because it is an aggregate, not an identity.
 */
export function DonutChartTemplate<F = unknown>({
  data,
  valueLabel,
  centerLabel,
  maxSlices = 8,
  ...frame
}: ChartFrameProps<F> & {
  data: { label: string; value: number }[]
  /** Names the value in the tooltip ("Clients"). */
  valueLabel: string
  /** The caption under the total in the hole. */
  centerLabel: string
  maxSlices?: number
}) {
  const slices = foldSmallest(data, maxSlices)
  const total = slices.reduce((sum, d) => sum + d.value, 0)
  const sliceColor = (label: string, i: number) => (label === OTHER_SLICE ? 'var(--color-stat-track)' : seriesColor(i))

  const config = {
    value: { label: valueLabel },
    ...Object.fromEntries(slices.map((d, i) => [d.label, { label: d.label, color: sliceColor(d.label, i) }])),
  } satisfies ChartConfig

  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="pie" entrance="none" empty={slices.length === 0}>
      {/* Explicit h + w-full: inside the card's flex column, mx-auto/aspect-square
          collapsed the box to zero width and the donut never rendered. */}
      <ChartContainer config={config} className="h-full w-full">
        <PieChart>
          <ChartTooltip cursor={false} content={<AppTooltipContent config={config} hideLabel nameKey="label" />} />
          <Pie data={slices} dataKey="value" nameKey="label" innerRadius={55} strokeWidth={4}>
            {slices.map((d, i) => (
              <Cell key={d.label} fill={sliceColor(d.label, i)} />
            ))}
            <Label
              content={({ viewBox }) => {
                if (viewBox && 'cx' in viewBox && 'cy' in viewBox) {
                  return (
                    <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                      <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-panel-heading">
                        {total}
                      </tspan>
                      <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 18} className="fill-muted-foreground text-helper">
                        {centerLabel}
                      </tspan>
                    </text>
                  )
                }
              }}
            />
          </Pie>
          <ChartLegend content={<ChartLegendContent nameKey="label" />} />
        </PieChart>
      </ChartContainer>
    </ChartCard>
  )
}
