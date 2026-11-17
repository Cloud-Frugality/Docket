import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FIELD_INVALID_PICKER, OVERLAY_SURFACE } from '@/components/shared/dialog-form'
import { formatDate } from '@/lib/format'

// The app's date controls. They live apart from dialog-form.tsx so the
// sign-in path can use form tokens without pulling in react-day-picker.

// Trigger chrome for picker buttons, matching FIELD_SELECT. The 38px height is
// set here so it lines up with other drawer fields without every caller
// remembering; a caller can still override it.
const FIELD_PICKER = cn(
  'flex h-row w-full items-center justify-between gap-1.5 rounded-input border border-input bg-input-bg px-2.5',
  'text-body whitespace-nowrap transition-colors outline-none select-none',
  'not-focus:hover:border-input-hover',
  'focus:border-ring focus:ring-0 focus-visible:ring-0 data-[state=open]:border-ring',
)

// The calendar wrapper replaces its defaults with these rather than merging,
// so each one has to restate the default's layout classes or the layout collapses.
const CALENDAR_CLASSNAMES = {
  month_caption: 'flex h-(--cell-size) w-full items-center justify-center px-(--cell-size) border-b border-border',
  caption_label: 'text-body font-medium select-none',
  weekday: 'flex-1 select-none text-body font-normal text-foreground',
  day_button: 'text-body',
}

const CALENDAR_MODIFIER_CLASSNAMES = { inRange: 'bg-primary/20' }

// The padding is on the pane, not the popover, so the divider between panes
// runs edge to edge.
const CALENDAR_PANE = 'p-3 [--cell-size:calc(--spacing(9)*1.04)]'

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * One calendar pane. With monthPicker, clicking the caption swaps in a month
 * grid with a year stepper, which react-day-picker has no built-in for.
 * Exported so a surface with its own trigger can reuse it rather than build a
 * second calendar.
 */
export function RangeCalendar({
  monthPicker,
  selected,
  defaultMonth,
  disabled,
  onSelect,
  inRange,
  yearStart,
  yearEnd,
}: {
  monthPicker: boolean
  selected?: Date
  defaultMonth?: Date
  disabled?: React.ComponentProps<typeof Calendar>['disabled']
  onSelect: (date: Date | undefined) => void
  inRange?: Record<string, { after: Date; before: Date }>
  yearStart: number
  yearEnd: number
}) {
  const weekdayFormatter = { formatWeekdayName: (date: Date) => format(date, 'EEEEEE') }

  if (!monthPicker) {
    return (
      <Calendar
        mode="single"
        // fixedWeeks: always six rows, so paging months never resizes the popup.
        fixedWeeks
        selected={selected}
        defaultMonth={defaultMonth}
        disabled={disabled}
        className={CALENDAR_PANE}
        formatters={weekdayFormatter}
        classNames={CALENDAR_CLASSNAMES}
        modifiers={inRange}
        modifiersClassNames={CALENDAR_MODIFIER_CLASSNAMES}
        onSelect={onSelect}
      />
    )
  }

  return (
    <MonthPickerPane
      selected={selected}
      defaultMonth={defaultMonth}
      disabled={disabled}
      onSelect={onSelect}
      inRange={inRange}
      weekdayFormatter={weekdayFormatter}
      yearStart={yearStart}
      yearEnd={yearEnd}
    />
  )
}

function MonthPickerPane({
  selected,
  defaultMonth,
  disabled,
  onSelect,
  inRange,
  weekdayFormatter,
  yearStart,
  yearEnd,
}: {
  selected?: Date
  defaultMonth?: Date
  disabled?: React.ComponentProps<typeof Calendar>['disabled']
  onSelect: (date: Date | undefined) => void
  inRange?: Record<string, { after: Date; before: Date }>
  weekdayFormatter: { formatWeekdayName: (date: Date) => string }
  yearStart: number
  yearEnd: number
}) {
  // Controlled so the month grid can set the displayed month. The popover
  // unmounts on close, so this re-seeds each open.
  const [month, setMonth] = useState<Date>(defaultMonth ?? selected ?? new Date())
  const [picking, setPicking] = useState(false)
  const year = month.getFullYear()
  const today = new Date()

  const captionClassNames = {
    ...CALENDAR_CLASSNAMES,
    // The caption button draws its own border.
    month_caption: 'p-0',
    // The nav bar spans the whole top row over the caption, so its empty middle
    // would swallow clicks meant for it. Only the arrows take pointer events.
    nav: 'absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1 pointer-events-none [&_button]:pointer-events-auto',
  }

  return (
    <div className="relative">
      <div className={cn('transition-[opacity,transform] duration-200 ease-out', picking ? 'scale-105 opacity-0' : 'scale-100 opacity-100')}>
        <Calendar
          mode="single"
          fixedWeeks
          month={month}
          onMonthChange={setMonth}
          startMonth={new Date(yearStart, 0, 1)}
          endMonth={new Date(yearEnd, 11, 31)}
          selected={selected}
          disabled={disabled}
          className={CALENDAR_PANE}
          formatters={weekdayFormatter}
          classNames={captionClassNames}
          modifiers={inRange}
          modifiersClassNames={CALENDAR_MODIFIER_CLASSNAMES}
          onSelect={onSelect}
          components={{
            // The nav arrows are a separate component and stay put.
            MonthCaption: () => (
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="flex h-(--cell-size) w-full items-center justify-center gap-1 border-b border-border text-body font-medium transition-colors select-none hover:text-foreground"
              >
                {format(month, 'MMMM yyyy')}
              </button>
            ),
          }}
        />
      </div>

      {/* Laid over the day pane so the popup keeps its size. */}
      <div
        aria-hidden={!picking}
        className={cn(
          // bg-popover to match the fill showing through the transparent day calendar.
          'absolute inset-0 flex flex-col bg-popover transition-[opacity,transform] duration-200 ease-out',
          CALENDAR_PANE,
          picking ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0',
        )}
      >
        <div className="flex h-(--cell-size) items-center justify-between border-b border-border">
          <button
            type="button"
            aria-label="Previous year"
            disabled={year <= yearStart}
            onClick={() => setMonth(new Date(year - 1, month.getMonth(), 1))}
            className="flex size-(--cell-size) items-center justify-center rounded-(--cell-radius) text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-body font-medium select-none">{year}</span>
          <button
            type="button"
            aria-label="Next year"
            disabled={year >= yearEnd}
            onClick={() => setMonth(new Date(year + 1, month.getMonth(), 1))}
            className="flex size-(--cell-size) items-center justify-center rounded-(--cell-radius) text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className="mt-2 grid flex-1 grid-cols-4 gap-1">
          {MONTH_LABELS.map((label, i) => {
            const isSelected = !!selected && selected.getFullYear() === year && selected.getMonth() === i
            const isToday = today.getFullYear() === year && today.getMonth() === i
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setMonth(new Date(year, i, 1))
                  setPicking(false)
                }}
                className={cn(
                  'relative flex items-center justify-center rounded-(--cell-radius) text-body transition-colors',
                  isSelected ? 'bg-primary/20 text-foreground' : 'text-foreground hover:bg-muted',
                )}
              >
                {label}
                {isToday && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// One trigger opening two calendars side by side, start and end. They're two
// values rather than one range because the server stores separate start and
// end dates. Values are `yyyy-MM-dd` strings.
export function DateRangeField({
  id,
  from,
  to,
  onChange,
  placeholder,
  invalid,
  // On by default since dates here run years out. startMonth and endMonth
  // bound the year stepper, which otherwise runs ten years either way.
  monthPicker = true,
  startMonth,
  endMonth,
  triggerClassName,
  // Inline style is the reliable way to override FIELD_PICKER's background.
  triggerStyle,
  disabled = false,
  /** Days to block, the same matcher DateField takes. */
  disabledDays,
}: {
  id: string
  from: string
  to: string
  onChange: (from: string, to: string) => void
  placeholder: string
  invalid?: boolean
  disabled?: boolean
  disabledDays?: React.ComponentProps<typeof Calendar>['disabled']
  monthPicker?: boolean
  startMonth?: Date
  endMonth?: Date
  triggerClassName?: string
  triggerStyle?: React.CSSProperties
}) {
  const [open, setOpen] = useState(false)
  const fromDate = from ? parseISO(from) : undefined
  const toDate = to ? parseISO(to) : undefined
  const inRange = fromDate && toDate ? { inRange: { after: fromDate, before: toDate } } : undefined
  const now = new Date()
  const yearStart = startMonth?.getFullYear() ?? now.getFullYear() - 10
  const yearEnd = endMonth?.getFullYear() ?? now.getFullYear() + 10

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          style={triggerStyle}
          className={cn(FIELD_PICKER, invalid && FIELD_INVALID_PICKER, 'disabled:cursor-default', triggerClassName)}
        >
          <span className={cn('truncate', !from && 'text-muted-foreground')}>
            {from ? `${formatDate(from)} – ${to ? formatDate(to) : 'Select End Date'}` : placeholder}
          </span>
          <CalendarIcon size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn('w-auto p-0', OVERLAY_SURFACE)}>
        {/* Captioned From and To, or the pair reads as one broken range picker. */}
        <div className="flex divide-x divide-border">
          <div className="flex flex-col">
            <span className="px-3 pt-3 text-eyebrow tracking-wide text-muted-foreground uppercase">From</span>
          <RangeCalendar
            monthPicker={monthPicker}
            selected={fromDate}
            defaultMonth={fromDate}
            disabled={disabledDays}
            inRange={inRange}
            yearStart={yearStart}
            yearEnd={yearEnd}
            onSelect={(date) => {
              if (!date) return
              const nextFrom = format(date, 'yyyy-MM-dd')
              // A start moved past the current end clears the end instead of
              // leaving an invalid pair behind.
              const nextTo = to && nextFrom <= to ? to : ''
              onChange(nextFrom, nextTo)
              if (nextTo) setOpen(false)
            }}
          />
          </div>
          <div className="flex flex-col">
            <span className="px-3 pt-3 text-eyebrow tracking-wide text-muted-foreground uppercase">To</span>
          <RangeCalendar
            // Remounted when the start month changes so the end calendar follows
            // it. defaultMonth only applies on mount in react-day-picker.
            key={fromDate ? format(fromDate, 'yyyy-MM') : 'no-start'}
            monthPicker={monthPicker}
            selected={toDate}
            defaultMonth={toDate ?? fromDate}
            // Never before the start, and never outside the caller's window.
            disabled={
              [
                ...(fromDate ? [{ before: fromDate }] : []),
                ...(disabledDays ? [disabledDays] : []),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ] as any
            }
            inRange={inRange}
            yearStart={yearStart}
            yearEnd={yearEnd}
            onSelect={(date) => {
              if (!date) return
              onChange(from, format(date, 'yyyy-MM-dd'))
              if (from) setOpen(false)
            }}
          />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// A single date on the same calendar, used instead of a native date input,
// which looks different on every OS. The value is a `yyyy-MM-dd` string.
export function DateField({
  id,
  value,
  onChange,
  placeholder,
  invalid,
  monthPicker = true,
  startMonth,
  endMonth,
  // Days to block, e.g. { before: start } so an end date can't precede it.
  disabled,
  triggerClassName,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  invalid?: boolean
  monthPicker?: boolean
  startMonth?: Date
  endMonth?: Date
  disabled?: React.ComponentProps<typeof Calendar>['disabled']
  triggerClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? parseISO(value) : undefined
  const now = new Date()
  const yearStart = startMonth?.getFullYear() ?? now.getFullYear() - 10
  const yearEnd = endMonth?.getFullYear() ?? now.getFullYear() + 10

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          aria-invalid={invalid || undefined}
          className={cn(FIELD_PICKER, invalid && FIELD_INVALID_PICKER, triggerClassName)}
        >
          <span className={cn('truncate', !value && 'text-muted-foreground')}>
            {value ? formatDate(value) : placeholder}
          </span>
          <CalendarIcon size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn('w-auto p-0', OVERLAY_SURFACE)}>
        <RangeCalendar
          monthPicker={monthPicker}
          selected={selected}
          defaultMonth={selected}
          disabled={disabled}
          yearStart={yearStart}
          yearEnd={yearEnd}
          onSelect={(date) => {
            if (!date) return
            onChange(format(date, 'yyyy-MM-dd'))
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
