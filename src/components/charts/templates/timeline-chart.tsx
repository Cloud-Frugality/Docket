import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Tooltip as RadixTooltip } from 'radix-ui'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { TooltipPanel } from '@/components/shared/chart-panels'
import { ChartCard } from '@/components/reports/chart-scaffolding'
import { flattenTree, leafCount, timelineAxis, timelineBar, treeSpan } from '@/lib/chart-math'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ChartFrameProps } from './frame'

/** One row of the timeline. Rows with children are group rows (collapsible,
 *  on the group-header tier); rows without are leaves. */
export interface TimelineNode {
  id: string
  label: string
  /** Muted text after the label (" · Senior Developer"), on rows without a
   *  count badge. */
  sublabel?: string
  /** ISO yyyy-MM-dd, inclusive. */
  from: string
  to: string
  /** CHART_SERIES slot for the bar. A group's subtree usually shares one. */
  colorIndex?: number
  /** Status overrides the identity hue: amber and red mean status only, and
   *  muted greys the bar and strikes the label through (an ended row). */
  tone?: 'warning' | 'negative' | 'muted'
  /** Extra tooltip rows under From / To (an allocation, say). */
  details?: { label: string; value: ReactNode }[]
  /** Cells for the extra frozen columns, keyed by column key. */
  cells?: Record<string, ReactNode>
  children?: TimelineNode[]
}

/** An extra frozen column between the label and the axis (a role, a figure). */
export interface TimelineColumn {
  key: string
  label: string
  /** Fixed width, in px. */
  width: number
  align?: 'start' | 'end'
}

// Geometry (px). Bars are hand-positioned divs, not Recharts: Recharts has no
// timeline mark.
const DAY_PX = 2.6
const ROW_H = 40
const AXIS_H = 48
// Year band and month row split the axis header evenly.
const YEAR_H = 24
// A left gutter on the timeline so the first bar doesn't butt against the frozen
// columns' right border.
const AXIS_PAD = 16

// Row-surface tiers: column header on --card, group rows on --group-header,
// leaf rows on --background.
const GROUP_BG = 'bg-group-header'
const LEAF_BG = 'bg-background'

// The categorical ramp (src/lib/chart-palette.ts), all eight in the same order,
// spelled out as literal class names because Tailwind only emits classes it can
// see in the source. Keep it in step with CHART_SERIES.
const BAR_BG = [
  'bg-chart-cat-1',
  'bg-chart-cat-2',
  'bg-chart-cat-3',
  'bg-chart-cat-4',
  'bg-chart-cat-5',
  'bg-chart-cat-6',
  'bg-chart-cat-7',
  'bg-chart-cat-8',
]

function barColorClass(node: TimelineNode): string {
  if (node.tone === 'negative') return 'bg-chart-negative'
  if (node.tone === 'warning') return 'bg-warning'
  if (node.tone === 'muted') return 'bg-muted-foreground/40'
  return BAR_BG[(node.colorIndex ?? 0) % BAR_BG.length]
}

// Rough text width in px: the frozen columns auto-size, and measuring the DOM
// isn't worth it — a per-character estimate at 12px stops labels truncating.
function textWidth(text: string, per = 7): number {
  return text.length * per
}

/**
 * Timeline (gantt): a collapsible tree of rows, each a bar on one month axis,
 * with a frozen label column and a faint line at today. `showCount` puts a
 * leaf-count badge on group rows; without it they show their `sublabel`.
 */
export function TimelineChartTemplate<F = unknown>({
  nodes,
  labelHeader,
  columns = [],
  showCount = true,
  ...frame
}: ChartFrameProps<F> & {
  /** Top-level rows. */
  nodes: TimelineNode[]
  /** The label column's header ("Engagements"). */
  labelHeader: string
  columns?: TimelineColumn[]
  showCount?: boolean
}) {
  return (
    <ChartCard {...frame} filter={frame.filter ?? null} shape="timeline" entrance="none" empty={nodes.length === 0}>
      <TimelineBody nodes={nodes} labelHeader={labelHeader} columns={columns} showCount={showCount} />
    </ChartCard>
  )
}

function TimelineBody({
  nodes,
  labelHeader,
  columns,
  showCount,
}: {
  nodes: TimelineNode[]
  labelHeader: string
  columns: TimelineColumn[]
  showCount: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  // Visible width of the scroll pane — the axis pads itself with empty months
  // to at least fill it.
  const [containerW, setContainerW] = useState(0)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setContainerW(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const rows = useMemo(() => flattenTree(nodes, collapsed), [nodes, collapsed])

  // Auto-size the label column to its content, measured across the whole tree
  // (not just the expanded rows) so the width doesn't jump on collapse.
  const nameW = useMemo(() => {
    let name = 150
    for (const { node, depth } of flattenTree(nodes, new Set())) {
      const group = !!node.children?.length
      const badge = showCount && group ? 42 : 0
      const sub = !(showCount && group) && node.sublabel ? textWidth(` · ${node.sublabel}`, 6.2) : 0
      const w = 10 + depth * 18 + 24 + textWidth(node.label) + badge + sub + 14
      if (w > name) name = w
    }
    return Math.min(Math.ceil(name * 0.95), 380)
  }, [nodes, showCount])

  const labelW = nameW + columns.reduce((sum, c) => sum + c.width, 0)
  const span = useMemo(() => treeSpan(nodes), [nodes])
  const axis = useMemo(
    () => (span ? timelineAxis(span.from, span.to, { dayPx: DAY_PX, pad: AXIS_PAD, minWidth: containerW - labelW }) : null),
    [span, containerW, labelW],
  )

  function toggle(id: string) {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
  }

  const gridCell = 'flex items-center border-l border-border'

  return (
    // Fills the card's box and draws its own outer border, since the card's
    // padding floats it off the chrome.
    <div className="flex h-full flex-col overflow-hidden rounded-card border border-border bg-card">
      <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
        {axis && (
          <div className="relative" style={{ width: labelW + axis.width }}>
            {/* Axis header: year band over month ticks, frozen to the top; the
                label corner frozen to both edges (z above the rows). */}
            <div className="sticky top-0 z-30 flex bg-card">
              <div
                className="sticky left-0 z-20 flex shrink-0 border-r border-b border-border border-r-sidebar-border bg-card text-label text-foreground"
                style={{ width: labelW, height: AXIS_H }}
              >
                <span className="flex items-center pr-2 pl-3" style={{ width: nameW }}>
                  {labelHeader}
                </span>
                {columns.map((c) => (
                  <span key={c.key} className={cn(gridCell, 'px-3', c.align === 'end' && 'justify-end')} style={{ width: c.width }}>
                    {c.label}
                  </span>
                ))}
              </div>
              <div className="relative shrink-0 border-b border-border bg-card" style={{ width: axis.width, height: AXIS_H }}>
                {axis.years.map((year, i) => (
                  <div
                    key={year.year}
                    className={cn('absolute top-0 flex items-center justify-center border-b border-border text-helper text-chart-axis', i > 0 && 'border-l')}
                    style={{ left: year.left, width: year.width, height: YEAR_H }}
                  >
                    {year.year}
                  </div>
                ))}
                {axis.months.map((month, i) => (
                  <div
                    key={month.key}
                    className={cn('absolute flex items-center justify-center border-border/50 text-helper text-chart-axis', i > 0 && 'border-l')}
                    style={{ left: month.left, width: month.width, top: YEAR_H, height: AXIS_H - YEAR_H }}
                  >
                    {month.short}
                  </div>
                ))}
              </div>
            </div>

            {rows.map(({ node, depth }, index) => {
              const bar = timelineBar(axis, node.from, node.to, { dayPx: DAY_PX, pad: AXIS_PAD })
              const group = !!node.children?.length
              const rowBg = group ? GROUP_BG : LEAF_BG
              const muted = node.tone === 'muted'
              return (
                <div key={node.id} className={cn('group flex border-b border-border hover:bg-row-hover', rowBg)} style={{ height: ROW_H }}>
                  <div className={cn('sticky left-0 z-20 flex shrink-0 border-r border-r-sidebar-border group-hover:bg-row-hover', rowBg)} style={{ width: labelW }}>
                    <div className="flex min-w-0 items-center gap-1.5 pr-2" style={{ width: nameW, paddingLeft: 10 + depth * 18 }}>
                      {group ? (
                        <button
                          type="button"
                          onClick={() => toggle(node.id)}
                          className="shrink-0 rounded-badge p-0.5 text-muted-foreground hover:text-foreground"
                          title={collapsed.has(node.id) ? 'Expand' : 'Collapse'}
                        >
                          {collapsed.has(node.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        </button>
                      ) : (
                        <span className="w-[18px] shrink-0" />
                      )}
                      <span
                        className={cn('truncate text-label', group && !showCount ? 'font-medium' : 'font-normal', muted && 'text-muted-foreground line-through')}
                        title={node.label}
                      >
                        {node.label}
                      </span>
                      {showCount && group ? (
                        <Badge variant="outline" className="ml-0.5 shrink-0 rounded-pill border-border bg-surface-raised px-2 text-helper font-normal text-foreground">
                          {leafCount(node)}
                        </Badge>
                      ) : (
                        node.sublabel && (
                          <span className="truncate text-helper text-muted-foreground" title={node.sublabel}>
                            · {node.sublabel}
                          </span>
                        )
                      )}
                    </div>
                    {columns.map((c) => (
                      <div
                        key={c.key}
                        className={cn(gridCell, 'min-w-0 px-3 text-helper tabular-nums', c.align === 'end' && 'justify-end', group && 'font-medium')}
                        style={{ width: c.width }}
                      >
                        <span className="truncate">{node.cells?.[c.key] ?? ''}</span>
                      </div>
                    ))}
                  </div>
                  <div className="relative shrink-0" style={{ width: axis.width }}>
                    {axis.today !== null && <span className="absolute inset-y-0 z-0 w-px bg-chart-negative/40" style={{ left: axis.today }} />}
                    {/* The visible bar is a 4px line, too thin to hover. The
                        tooltip trigger is this full-row-height band over the
                        bar's span (min 12px wide so a one-day bar is still
                        hittable); the thin bar sits centred inside it. */}
                    <BarTooltip node={node}>
                      <div className="absolute inset-y-0" style={{ left: bar.left, width: Math.max(bar.width, 12) }}>
                        {/* gantt-bar-in grows it out of its left edge on mount,
                            staggered down the rows. */}
                        <div
                          className={cn(
                            'gantt-bar-in absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-pill transition-colors',
                            barColorClass(node),
                            !group && !muted && 'opacity-85',
                          )}
                          style={{ width: bar.width, '--bar-delay': `${Math.min(index, 30) * 18}ms` } as CSSProperties}
                        />
                      </div>
                    </BarTooltip>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// Bar hover tooltip in the shared chart-tooltip chrome: a header naming the row,
// then From / To and any detail rows beneath.
function BarTooltip({ node, children }: { node: TimelineNode; children: ReactNode }) {
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95"
        >
          <TooltipPanel className="min-w-[180px]">
            <div className="mb-1 truncate font-medium text-foreground">{node.label}</div>
            <div className="flex flex-col gap-1">
              {[
                { label: 'From', value: formatDate(node.from) },
                { label: 'To', value: formatDate(node.to) },
                ...(node.details ?? []),
              ].map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-6">
                  <span className="text-muted-foreground">{row.label}</span>
                  <span className="tabular-nums">{row.value}</span>
                </div>
              ))}
            </div>
          </TooltipPanel>
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  )
}
