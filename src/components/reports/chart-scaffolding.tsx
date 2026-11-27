import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Maximize2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { FIELD_INVALID_SELECT, FIELD_SELECT, OVERLAY_SURFACE } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { cn } from '@/lib/utils'

// The chart card and the multi-select, kept apart from the chart components so
// surfaces that only need these don't pull Recharts into their chunk.

// A chart's card: heading, the body, and Expand.
export function ChartCard({
  title,
  subtitle,
  className,
  loading = false,
  empty = false,
  emptyMessage,
  shape,
  children,
}: {
  title: string
  subtitle: string
  className?: string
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
  // Fullscreen view: Expand renders the chart body again in a portal dialog.
  const [expanded, setExpanded] = useState(false)
  // The dialog zooms open empty and the chart mounts once that settles, so
  // Recharts' own entrance isn't swallowed by the zoom. 620ms is the 600ms open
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
    <section className={cn('flex h-full flex-col gap-4 overflow-visible rounded-card border border-border bg-card p-4 text-foreground', className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-dialog-heading font-normal">{title}</h3>
          <p className="chart-subtitle text-helper text-muted-foreground">{subtitle}</p>
        </div>
        <div className="-m-1 flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="Expand"
            onClick={() => setExpanded(true)}
            className="cursor-pointer rounded-badge p-1 text-foreground/70 hover:text-foreground"
          >
            <Maximize2 size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">{body}</div>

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
          <div className="pr-10">
            <DialogTitle className="text-dialog-heading leading-tight font-normal">{title}</DialogTitle>
            <DialogDescription className="text-helper text-muted-foreground">{subtitle}</DialogDescription>
          </div>
          <div className="min-h-0 flex-1">{expandedReady ? body : null}</div>
        </DialogContent>
      </Dialog>
    </section>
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

/**
 * What an empty chart draws in place of its reading: a list's rows or a donut's ring.
 * Filled regions take --chart-ghost and outlines --chart-ghost-edge; both sit
 * under the card so a placeholder never reads as data. Pick the shape from
 * what the chart draws, not what its file is called.
 */
export type ChartShape = 'rows' | 'pie'

// Fixed rather than random, so a card does not redraw itself differently on
// every render, and uneven so each reads as data rather than as a loading bar.
const ROW_WIDTHS = [86, 64, 78, 45, 58, 32]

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

// The chart body with nothing in it. Loading is the plain spinner; the
// silhouette is only for a settled empty result, so a chart never claims "no
// data" with the feed still out. `children` overrides the default copy.
export function EmptyChart({
  loading = false,
  shape = 'rows',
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
