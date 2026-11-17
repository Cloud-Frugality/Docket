import { createContext, Fragment, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Grip, Maximize2, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import {
  FIELD_INVALID_SELECT,
  FIELD_SELECT,
  OVERLAY_SURFACE,
  POPOVER_PANEL,
} from '@/components/shared/dialog-form'
import { DateRangeField } from '@/components/shared/date-fields'
import { FilterField, FilterSections } from '@/components/shared/filter-drawer'
import { cn } from '@/lib/utils'
import { useClients } from '@/hooks/use-clients'
import { INDUSTRIES } from '@/lib/constants'
import {
  buildCardFilter,
  NO_FILTERS,
  REPORT_DIM_FIELDS,
  type CardFilter,
  type ChartFilter,
  type FilterDim,
  type ReportFilters,
} from '@/lib/chart-filters'
import { tr } from '@/lib/terms'
// Re-exported so imports of the filter math from here keep working.
export {
  ALL_DIMS,
  buildCardFilter,
  clearFilterDims,
  clientMatches,
  dimActive,
  filterRange,
  NO_FILTERS,
  REPORT_DIM_FIELDS,
  type CardFilter,
  type ChartFilter,
  type FilterDim,
  type ReportFilters,
} from '@/lib/chart-filters'

// The chart card and filter pieces, kept apart from the chart components so
// surfaces that only need these don't pull Recharts into their chunk.

// Adapts a ChartFilter plus the dims its data responds to into the card
// contract. Selections supersede the page filter for this chart only.
export function reportCardFilter(filter: ChartFilter, dims: FilterDim[]): CardFilter<ReportFilters> {
  return buildCardFilter({
    active: filter.active,
    value: filter.filters,
    dims,
    dimFields: REPORT_DIM_FIELDS,
    empty: NO_FILTERS,
    render: (draft, setDraft) => (
      <ReportFilterControls filters={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} dims={dims} />
    ),
    onApply: (draft) => filter.onChange(draft),
    onReset: filter.onReset,
  })
}

/**
 * A chart's own filter, in a popover so the chart stays visible while it is
 * narrowed. With a filter on, the button is a lit reset instead. Edits go into
 * a draft and reach the chart on Apply, so a half-made combination never
 * redraws it. Not a `.chart-drag-handle`, so clicking it never starts a drag.
 */
function ChartFilterButton<T>({ filter }: { filter: NonNullable<CardFilter<T>> }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<T>(filter.value)

  return (
    <>
      {filter.active && filter.onReset && !open ? (
        <button
          type="button"
          title="Reset this chart's filters"
          onClick={filter.onReset}
          className="cursor-pointer rounded-badge p-1 text-primary hover:text-primary"
        >
          <RotateCcw size={16} strokeWidth={1.5} />
        </button>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title="Filter this chart"
              onClick={() => setDraft(filter.value)}
              className="cursor-pointer rounded-badge p-1 text-foreground/70 hover:text-foreground"
            >
              <SlidersHorizontal size={16} strokeWidth={1.5} />
            </button>
          </PopoverTrigger>
          {/* align="end" so it hangs under the button rather than off the
              card's edge. */}
          <PopoverContent align="end" className={cn(POPOVER_PANEL, 'w-[320px]')}>
            <div className="scrollbar-slim flex max-h-[70vh] flex-col gap-4 overflow-y-auto p-4">
              {/* Plural, matching the page toolbar's "Filter Charts" button. */}
              <p className="text-label text-foreground">Filter Charts</p>
              {/* 38px field height, scoped to the controls so the buttons below
                  aren't inflated too. */}
              <div className="flex flex-col gap-4 [&_button]:h-row! [&_input]:h-row!">
                {filter.render(draft, setDraft)}
              </div>
              {/* Equal width, at the compact 32px: a popover is compact. */}
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 flex-1 text-button font-normal"
                  disabled={!filter.isFiltered(draft)}
                  onClick={() => setDraft(filter.clear(draft))}
                >
                  Clear Filter
                </Button>
                <Button
                  type="button"
                  className="h-8 flex-1 text-button font-normal"
                  onClick={() => {
                    filter.onApply(draft)
                    setOpen(false)
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </>
  )
}

// True once the dashboard grid has laid its cards out at their final size.
// Chart bodies wait for this so Recharts measures the right size and its
// entrance animation doesn't race the layout. Defaults true outside the
// dashboard.
export const ChartsReadyContext = createContext(true)

// Dashboard card. `chart-card` is targeted by index.css to swap the border
// for the dashed separator style while its grid item is dragged/resized. The
// grip (top-right) is the drag handle — react-grid-layout only initiates
// drags from `.chart-drag-handle`.
export function ChartCard<T>({
  title,
  subtitle,
  className,
  filter,
  actions,
  entrance = 'draw',
  loading = false,
  empty = false,
  emptyMessage,
  shape,
  children,
}: {
  title: string
  subtitle: string
  className?: string
  filter: CardFilter<T>
  /** Extra header icon-buttons, rendered just left of the filter icon (and in
   *  the expanded dialog's header too). */
  actions?: ReactNode
  /** How the expanded chart builds in: 'draw' wipes left to right (lines),
   *  'rise' bottom up (bars), 'none' where a wipe reads wrong (pies, tables). */
  entrance?: 'draw' | 'rise' | 'none'
  /** Body states, so a chart writes its body once instead of the loading/empty
   *  ternary: `loading` shows the centred spinner, then `empty` the EmptyChart
   *  copy (`emptyMessage` overrides its default), otherwise children render. */
  loading?: boolean
  empty?: boolean
  emptyMessage?: ReactNode
  /** What this chart draws, so its empty state can leave the right hole. */
  shape?: ChartShape
  children: ReactNode
}) {
  const chartsReady = useContext(ChartsReadyContext)
  // Fullscreen view. The card can't grow in place because react-grid-layout
  // positions items with transforms, which strand position:fixed, so Expand
  // renders the chart body again in a portal dialog.
  const [expanded, setExpanded] = useState(false)
  // The dialog zooms open empty and the chart mounts once that settles, so
  // Recharts' entrance isn't swallowed by the zoom. 620ms is the 600ms open
  // animation plus a settle frame.
  const [expandedReady, setExpandedReady] = useState(false)
  useEffect(() => {
    if (!expanded) {
      setExpandedReady(false)
      return
    }
    const timer = setTimeout(() => setExpandedReady(true), 620)
    return () => clearTimeout(timer)
  }, [expanded])
  // Shared by the card and the expanded dialog, so the two states can't drift.
  const body = loading
    ? <EmptyChart loading />
    : empty
      ? <EmptyChart shape={shape}>{emptyMessage}</EmptyChart>
      : children
  return (
    <section className={cn('chart-card flex h-full flex-col gap-4 overflow-visible rounded-card border border-border bg-card p-4 text-foreground', className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-dialog-heading font-normal">{title}</h3>
          <p className="chart-subtitle text-helper text-muted-foreground">{subtitle}</p>
        </div>
        <div className="-m-1 flex shrink-0 items-center gap-0.5">
          {actions}
          {filter && <ChartFilterButton filter={filter} />}
          <button
            type="button"
            title="Expand"
            onClick={() => setExpanded(true)}
            className="cursor-pointer rounded-badge p-1 text-foreground/70 hover:text-foreground"
          >
            <Maximize2 size={16} strokeWidth={1.5} />
          </button>
          <span
            className="chart-drag-handle cursor-grab rounded-badge p-1 text-foreground/70 hover:text-foreground active:cursor-grabbing"
            title="Drag to move"
          >
            <Grip size={16} strokeWidth={1.5} />
          </span>
        </div>
      </div>
      {/* Gate the body (not the card) so the cards appear immediately and only
          the charts animate in once the grid is settled. */}
      <div className="min-h-0 flex-1">{chartsReady ? body : null}</div>

      {/* The expanded view. The body mounts only while open, so a closed
          card runs one chart instance, not two. */}
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          className={cn(
            'flex h-[92vh] w-[96vw] max-w-none flex-col gap-4 rounded-card border border-border bg-card p-4 text-foreground ring-0 sm:max-w-none',
            // Layout-centred, not translate-centred: the same half-pixel border
            // blur cure as DIALOG_CONTENT (see dialog-form.tsx).
            'inset-0 m-auto translate-x-0 translate-y-0',
            'data-open:zoom-in-75 data-open:duration-600 data-open:ease-out',
            'data-closed:zoom-out-75 data-closed:duration-300 data-closed:ease-in',
          )}
        >
          {/* Same header as the card. pr-10 keeps the row clear of the
              dialog's own close button. */}
          <div className="flex items-start justify-between gap-3 pr-10">
            <div>
              <DialogTitle className="text-dialog-heading leading-tight font-normal">{title}</DialogTitle>
              <DialogDescription className="text-helper text-muted-foreground">{subtitle}</DialogDescription>
            </div>
            <div className="-m-1 flex shrink-0 items-center gap-0.5">
              {actions}
              {filter && <ChartFilterButton filter={filter} />}
            </div>
          </div>
          {/* The reveal class lands together with the body, so the wipe starts
              the moment the chart appears — not while the box is still empty. */}
          <div
            className={cn(
              'min-h-0 flex-1',
              expandedReady && entrance === 'draw' && 'chart-reveal-draw',
              expandedReady && entrance === 'rise' && 'chart-reveal-rise',
            )}
          >
            {expandedReady ? body : null}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

// The advanced-filter control stack (Client · Industry · Date Range) shared by
// the page filter bar and every per-chart filter popover.
export function ReportFilterControls({
  filters,
  onChange,
  dims,
}: {
  filters: ReportFilters
  onChange: (patch: Partial<ReportFilters>) => void
  // Which controls to render — a chart passes only the dimensions its data
  // actually filters on; the page bar passes ALL_DIMS.
  dims: FilterDim[]
}) {
  const clients = useClients()
  // Unique per instance so the date range's inputs don't collide across the
  // page bar and the chart popovers.
  const rangeId = useId()

  // Two captioned groups, in order: the client-side "what", then time.
  return (
    <FilterSections
      groups={[
        [
          dims.includes('client') && {
            name: tr('Client'),
            node: (
              <FilterMultiSelect
                label={tr('Client')}
                values={filters.clientIds}
                onChange={(next) => onChange({ clientIds: next })}
                options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.clientName }))}
                allLabel={tr('All Clients')}
              />
            ),
          },
          dims.includes('industry') && {
            name: 'Industry',
            node: (
              <FilterMultiSelect
                label="Industry"
                values={filters.industries}
                onChange={(next) => onChange({ industries: next })}
                options={INDUSTRIES.map((industry) => ({ value: industry, label: industry }))}
                allLabel="All Industries"
              />
            ),
          },
        ],
        [
          dims.includes('date') && {
            name: 'Date Range',
            node: (
              <FilterField label="Date Range">
                <DateRangeField
                  id={rangeId}
                  placeholder="Filter Date Range"
                  from={filters.from}
                  to={filters.to}
                  onChange={(nextFrom, nextTo) => onChange({ from: nextFrom, to: nextTo })}
                />
              </FilterField>
            ),
          },
        ],
      ]}
    />
  )
}

// Mirrors FIELD_SELECT_ITEM (the single-select popup rows) so the multi-select
// reads as the same control: the checked row gets the accent fill and the inset
// primary bar on its left; the checkbox item's own tick sits on the right.
// data-[state=checked] is the CheckboxItem's attribute (Select uses data-checked).
const MULTI_MENU_ITEM = cn(
  'text-body py-2 pl-3',
  'before:absolute before:inset-y-2 before:left-1 before:w-0.5 before:rounded-full before:bg-transparent',
  'data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground data-[state=checked]:before:bg-primary',
)

// Six items visible, then radix-Select-style hover-scroll arrows — the menu
// primitive has no scroll buttons of its own, so these replicate them: shown
// only when there is more list in that direction, scrolling while hovered.
const MENU_VISIBLE_ITEMS = 6

function ScrollableMenu({ itemCount, children }: { itemCount: number; children: ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const scrollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const [atTop, setAtTop] = useState(true)
  const [atBottom, setAtBottom] = useState(true)
  const overflows = itemCount > MENU_VISIBLE_ITEMS

  function update() {
    const el = viewportRef.current
    if (!el) return
    setAtTop(el.scrollTop <= 0)
    setAtBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
  }
  // Measure once the menu has laid out (it mounts on open).
  useEffect(() => {
    const frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [itemCount])

  function startScroll(direction: 1 | -1) {
    stopScroll()
    scrollTimer.current = setInterval(() => {
      viewportRef.current?.scrollBy({ top: direction * 8 })
      update()
    }, 32)
  }
  function stopScroll() {
    if (scrollTimer.current) {
      clearInterval(scrollTimer.current)
      scrollTimer.current = null
    }
  }
  useEffect(() => stopScroll, [])

  if (!overflows) return <>{children}</>

  return (
    <>
      {!atTop && (
        <div
          className="flex cursor-default items-center justify-center py-1"
          onPointerEnter={() => startScroll(-1)}
          onPointerLeave={stopScroll}
        >
          <ChevronUp className="size-4 text-muted-foreground" />
        </div>
      )}
      <div ref={viewportRef} onScroll={update} className="max-h-48 overflow-y-auto [scrollbar-width:none]">
        {children}
      </div>
      {!atBottom && (
        <div
          className="flex cursor-default items-center justify-center py-1"
          onPointerEnter={() => startScroll(1)}
          onPointerLeave={stopScroll}
        >
          <ChevronDown className="size-4 text-muted-foreground" />
        </div>
      )}
    </>
  )
}

// The checkbox twin of FilterSelect: a multi-select styled as the app's select
// trigger, its summary the picked labels (or a count past two). Shares the
// menu-item styling and hover-scroll above so every multi-select reads the
// same.
export function FilterMultiSelect({
  label,
  values,
  options,
  onChange,
  allLabel = 'All',
  disabled = false,
  required = false,
  invalid = false,
  keepPlaceholder = false,
}: {
  label: string
  values: string[]
  // `group` pins options under a client header (used by Engagement across
  // several clients, where names repeat); options must arrive sorted by group.
  options: { value: string; label: string; flagCode?: string; group?: string }[]
  onChange: (values: string[]) => void
  allLabel?: string
  disabled?: boolean
  /** Marks the label, for the forms that use this as a mandatory field rather
   *  than as a filter (the user drawers' Access Roles). */
  required?: boolean
  /** Flags the trigger orange once a save has been attempted, the treatment
   *  every other required field in the app uses. */
  invalid?: boolean
  /** Holds the trigger on its placeholder even once things are picked, for
   *  callers that show the selection below it as chips. */
  keepPlaceholder?: boolean
}) {
  const summary =
    values.length === 0 || keepPlaceholder
      ? allLabel
      : values.length <= 2
        ? options.filter((o) => values.includes(o.value)).map((o) => o.label).join(', ')
        : `${values.length} selected`
  function toggle(value: string) {
    onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
  }
  // Group headers add rows too, so count them for the menu's overflow sizing to
  // stays right.
  const groupCount = new Set(options.map((o) => o.group).filter(Boolean)).size
  return (
    <FilterField label={label} required={required}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <button
            type="button"
            data-size="default"
            disabled={disabled}
            aria-invalid={invalid || undefined}
            className={cn(
              FIELD_SELECT,
              'flex items-center justify-between border border-input px-3 text-left',
              invalid && FIELD_INVALID_SELECT,
            )}
          >
            <span className="truncate">{summary}</span>
            <ChevronDown className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className={cn('min-w-(--radix-dropdown-menu-trigger-width) max-w-[360px] p-1', OVERLAY_SURFACE)}
        >
          {/* Pinned above the (scrolling) options so "All" is always reachable —
              picking it clears the selection, the way back to the All summary
              without closing or clearing the whole drawer. Checked = nothing
              selected. */}
          <DropdownMenuCheckboxItem
            checked={values.length === 0}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => onChange([])}
            className={MULTI_MENU_ITEM}
          >
            {allLabel}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <ScrollableMenu itemCount={options.length + groupCount}>
            {options.map((o, i) => (
              <Fragment key={o.value}>
                {o.group && o.group !== options[i - 1]?.group && (
                  <DropdownMenuLabel className="px-2 pt-2 pb-1 text-eyebrow font-normal tracking-wide text-muted-foreground uppercase">
                    {o.group}
                  </DropdownMenuLabel>
                )}
                <DropdownMenuCheckboxItem
                  checked={values.includes(o.value)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={() => toggle(o.value)}
                  className={MULTI_MENU_ITEM}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    {o.flagCode && (
                      // Empty alt: the label alongside already carries the meaning.
                      <img src={`/flags/${o.flagCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />
                    )}
                    {o.label}
                  </span>
                </DropdownMenuCheckboxItem>
              </Fragment>
            ))}
          </ScrollableMenu>
        </DropdownMenuContent>
      </DropdownMenu>
    </FilterField>
  )
}

// The plot margin the timeline/bar charts share: a nudge off the card's left
// edge and clearance on the right. Spread it to add a top margin
// (`{{ ...CHART_MARGIN, top: 6 }}`).
export const CHART_MARGIN = { left: 4, right: 12 }

// One label/value line of a chart tooltip: muted label left, tabular figure
// right. Rows needing a tone, border or richer spans stay hand-written.
export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

/**
 * What an empty chart draws in place of its reading, one shape per chart type.
 * Filled regions take --chart-ghost and outlines --chart-ghost-edge; both sit
 * under the card so a placeholder never reads as data. Pick the shape from
 * what the chart draws, not what its file is called.
 */
export type ChartShape = 'bars' | 'rows' | 'line' | 'area' | 'pie' | 'timeline'

// Fixed rather than random, so a card does not redraw itself differently on
// every render, and uneven so each reads as data rather than as a loading bar.
const BAR_HEIGHTS = [42, 68, 34, 82, 56, 74, 48]
const ROW_WIDTHS = [86, 64, 78, 45, 58, 32]
// A polyline across a 100x100 box, drawn as an SVG so the line is a line rather
// than a row of blocks pretending to be one.
const LINE_POINTS = '0,72 18,44 36,58 54,22 72,38 90,14 100,26'
// A gantt's rows start and stop at different points, which is the whole
// difference between one and a bar chart.
const TIMELINE_BARS = [
  { left: 4, width: 38 },
  { left: 26, width: 46 },
  { left: 12, width: 30 },
  { left: 48, width: 44 },
  { left: 34, width: 28 },
]

/** A ghost bar: its own fill and edge rather than --muted, because a recessed
 *  shape reads as where a reading would go, and a raised one as the reading. */
const GHOST_BAR = 'h-full w-full bg-chart-ghost border border-chart-ghost-edge'

/** The chart's silhouette. Never shimmers: it stands for a reading that is not
 *  coming, where the spinner covers one that is. */
function ChartSilhouette({ shape }: { shape: ChartShape }) {
  if (shape === 'pie') {
    return (
      <div aria-hidden className="flex h-full min-h-32 items-center justify-center p-4">
        {/* A ring, not a disc: every pie on this app is a donut. Its 16px band
            is a filled region, not an outline, so it takes the fill colour. */}
        <div className="aspect-square h-full max-h-[132px] rounded-circle border-[16px] border-chart-ghost" />
      </div>
    )
  }

  if (shape === 'rows') {
    return (
      <div aria-hidden className="flex h-full min-h-32 flex-col justify-center gap-2 border-l border-border py-4 pr-4 pl-2">
        {ROW_WIDTHS.map((width, i) => (
          <div key={i} style={{ width: `${width}%` }} className="h-3">
            <div className={GHOST_BAR} />
          </div>
        ))}
      </div>
    )
  }

  if (shape === 'timeline') {
    return (
      <div aria-hidden className="flex h-full min-h-32 flex-col justify-center gap-2 border-l border-border py-4 pr-4 pl-2">
        {TIMELINE_BARS.map((bar, i) => (
          <div key={i} style={{ marginLeft: `${bar.left}%`, width: `${bar.width}%` }} className="h-3">
            <div className={cn(GHOST_BAR, 'rounded-pill')} />
          </div>
        ))}
      </div>
    )
  }

  if (shape === 'line' || shape === 'area') {
    return (
      <div aria-hidden className="h-full min-h-32 border-b border-border px-4 pt-6 pb-0">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
          {/* Filled for a line chart too: a bare stroke in the edge colour
              vanishes against the card, because the edge is meant to sit on
              a ghost fill. */}
          <polygon points={`${LINE_POINTS} 100,100 0,100`} className="fill-chart-ghost" />
          <polyline
            points={LINE_POINTS}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            className="text-chart-ghost-edge"
          />
        </svg>
      </div>
    )
  }

  return (
    <div aria-hidden className="flex h-full min-h-32 items-end gap-2 border-b border-border px-4 pt-6 pb-0">
      {BAR_HEIGHTS.map((height, i) => (
        // A percentage height is the datum this shape is drawn from, not a
        // hardcoded size.
        <div key={i} style={{ height: `${height}%` }} className="min-w-0 flex-1">
          <div className={GHOST_BAR} />
        </div>
      ))}
    </div>
  )
}

// The chart body with nothing in it. Loading is the plain spinner; the
// silhouette is only for a settled empty result, so a chart never claims "no
// data" with the feed still out. `children` overrides the default copy.
export function EmptyChart({
  loading = false,
  shape = 'bars',
  children,
}: {
  loading?: boolean
  shape?: ChartShape
  children?: ReactNode
}) {
  if (loading) {
    return (
      <div className="flex h-full min-h-32 items-center justify-center px-4">
        <Spinner className="size-6" />
      </div>
    )
  }

  return (
    <div className="relative h-full min-h-32">
      <div className="h-full">
        <ChartSilhouette shape={shape} />
      </div>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
        {/* A scrim, because the silhouette would otherwise show through. */}
        <p className="rounded-card bg-background/85 px-3 py-2 text-center text-body text-muted-foreground">
          {children ?? 'No data to chart yet.'}
        </p>
      </div>
    </div>
  )
}
