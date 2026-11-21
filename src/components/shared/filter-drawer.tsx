import { Fragment, useId, useState, type ReactNode } from 'react'
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetClose, SheetFooter } from '@/components/ui/sheet'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AppSheet } from '@/components/shared/app-sheet'
import { FIELD_INPUT, FIELD_SELECT, FIELD_SELECT_CONTENT, FIELD_SELECT_ITEM, FormSection, NO_AUTOFILL } from '@/components/shared/dialog-form'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import { RequiredMark } from '@/components/shared/required-mark'
import { cn } from '@/lib/utils'

// The app's filter drawer. The controls edit a draft the caller holds, and
// nothing applies until Apply. Closing any other way drops the draft, and the
// caller re-seeds it on the next open.
export function FilterDrawer({
  trigger,
  title = 'Filters',
  isFiltered = false,
  onClear,
  clearLabel = 'Clear Filter',
  onApply,
  children,
  open,
  onOpenChange,
  contentClassName,
  columns = 1,
  width = 368,
}: {
  /** Optional opener. Leave it out to drive the drawer with `open`. */
  trigger?: ReactNode
  title?: string
  /** Whether the draft has anything set. Enables Clear. */
  isFiltered?: boolean
  onClear?: () => void
  clearLabel?: string
  /** Commits the draft, before the drawer closes. */
  onApply?: () => void
  children: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  contentClassName?: string
  /** Two columns on a wider drawer, for surfaces with many fields. */
  columns?: 1 | 2
  /** Width for one column. Two columns pick their own. */
  width?: 340 | 368
}) {
  const wide = columns === 2
  return (
    <AppSheet
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      width={wide ? 520 : width}
      contentClassName={contentClassName}
      footer={
        // justify-evenly so the gaps either side of and between the buttons match.
        <SheetFooter className="flex-row items-center justify-evenly border-t border-border py-4">
          {onClear ? (
            <Button variant="outline" className="h-row w-[147px] text-body font-normal" disabled={!isFiltered} onClick={onClear}>
              {clearLabel}
            </Button>
          ) : (
            <span />
          )}
          <SheetClose asChild>
            <Button className="h-row w-[147px] text-body font-normal" onClick={onApply}>
              Apply
            </Button>
          </SheetClose>
        </SheetFooter>
      }
    >
      {/* items-start so a taller field doesn't stretch the one beside it. */}
      <div
        className={cn(
          'scrollbar-slim min-h-0 flex-1 gap-4 overflow-y-auto px-5 py-5 [&_button]:h-row! [&_input]:h-row!',
          wide ? 'grid grid-cols-2 items-start gap-x-4' : 'flex flex-col',
        )}
      >
        {children}
      </div>
    </AppSheet>
  )
}

export function FilterField({
  label,
  children,
  required,
  className,
  htmlFor,
}: {
  label: string
  children: ReactNode
  /** Adds an asterisk. Fields are optional unless marked. */
  required?: boolean
  /** Pass col-span-2 here for a full-width field in a two-column grid. */
  className?: string
  /**
   * Makes the caption a real <label>. Pass it when the child is a plain input,
   * so screen readers name it. Radix triggers name themselves and would
   * double-fire inside a label, so it's opt-in.
   */
  htmlFor?: string
}) {
  const caption = (
    <>
      {label}
      {required && <RequiredMark />}
    </>
  );
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-body font-normal text-foreground">
          {caption}
        </label>
      ) : (
        <span className="text-body font-normal text-foreground">{caption}</span>
      )}
      {children}
    </div>
  )
}

/** A rendered filter control and the name it goes by in a section caption. */
export type FilterControl = { name: string; node: ReactNode }

// Builds "A, B and C" from the controls that actually rendered, since a chart
// shows a different subset each time. About 32 characters fits one line. If a
// caption wraps, split the group rather than shortening a field's name.
function joinNames(controls: FilterControl[]) {
  const names = controls.map((c) => c.name)
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// A lone control joins its neighbour, since a caption naming one field just
// repeats its label. It folds forward, except at the end, where it folds back.
function mergeLoneControls(groups: FilterControl[][]): FilterControl[][] {
  const sections: FilterControl[][] = []
  for (const group of groups) {
    const previous = sections[sections.length - 1]
    if (previous && previous.length < 2) previous.push(...group)
    else sections.push([...group])
  }
  if (sections.length > 1 && sections[sections.length - 1].length < 2) {
    sections[sections.length - 2].push(...sections.pop()!)
  }
  return sections
}

/**
 * Lays filter controls out in captioned sections. Callers list every control
 * the surface could show and pass false for the ones it doesn't. With only one
 * section left there's no caption, since it would just head the whole body.
 */
export function FilterSections({ groups }: { groups: (FilterControl | false)[][] }) {
  const present = groups.map((group) => group.filter((control): control is FilterControl => control !== false))
  const sections = mergeLoneControls(present.filter((group) => group.length > 0))
  const captioned = sections.length > 1
  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => (
        <Fragment key={section[0].name}>
          {captioned && <FormSection label={joinNames(section)} />}
          {section.map((control) => (
            <Fragment key={control.name}>{control.node}</Fragment>
          ))}
        </Fragment>
      ))}
    </div>
  )
}

// The card sections' filter: a search box, which applies live, plus selects
// that apply on Apply. The caller owns both the applied filters and the draft.
export function CardFilterDrawer({
  search,
  onSearchChange,
  searchPlaceholder = 'Search…',
  filtered = false,
  onClear,
  open,
  onOpenChange,
  onApply,
  onDraftClear,
  draftFiltered = false,
  children,
  columns = 1,
  disabled = false,
  trigger,
}: {
  search: string
  onSearchChange: (value: string) => void
  searchPlaceholder?: string
  /** Anything applied, search included. Turns the trigger into Clear Filter. */
  filtered?: boolean
  onClear?: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: () => void
  onDraftClear?: () => void
  /** Whether the draft has anything set. Enables the drawer's Clear. */
  draftFiltered?: boolean
  children: ReactNode
  columns?: 1 | 2
  /**
   * Greys the trigger when there's nothing to narrow, so the toolbar keeps its
   * shape. Don't set it because the filter matched nothing: that's when people
   * need to clear it.
   */
  disabled?: boolean
  /** Stands in for the Filter Cards and Clear Filter buttons, where the page draws its own. */
  trigger?: ReactNode
}) {
  const searchId = useId()
  return (
    <>
      {/* Only flips to Clear while closed, so the drawer stays mounted through
          its close animation. */}
      {trigger !== undefined ? (
        trigger
      ) : filtered && onClear && !open ? (
        <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={onClear}>
          <RotateCcw size={14} />
          Clear Filter
        </Button>
      ) : (
        // Same wording as the drawer it opens.
        <Button
          variant="ghost"
          size="sm"
          className={PANEL_BUTTON}
          disabled={disabled}
          onClick={() => onOpenChange(true)}
        >
          <SlidersHorizontal size={14} />
          Filter Cards
        </Button>
      )}
      <FilterDrawer
        open={open}
        onOpenChange={onOpenChange}
        title="Filter Cards"
        isFiltered={draftFiltered}
        onClear={onDraftClear}
        onApply={onApply}
        columns={columns}
        width={340}
      >
        {/* Search runs full width rather than sharing a row. */}
        <div className={columns === 2 ? 'col-span-2' : undefined}>
          <FilterField label="Search" htmlFor={searchId}>
            <div className="relative">
              <Search size={14} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={searchId}
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                autoComplete={NO_AUTOFILL}
                spellCheck={false}
                className={cn(FIELD_INPUT, 'pl-9')}
              />
            </div>
          </FilterField>
        </div>
        {children}
      </FilterDrawer>
    </>
  )
}

export type FilterOption = { value: string; label: string; flagCode?: string }

// Radix needs a non-empty value for the "All" item, but callers use '' for no
// filter. Translating here means no caller has to remember to.
const NO_CONSTRAINT = 'all'

// A labelled dropdown filter with a leading "All" option.

export function FilterSelect({
  label,
  value,
  onValueChange,
  options,
  allLabel = 'All',
  disabled = false,
  contentClassName,
  searchable = false,
  searchPlaceholder = 'Search',
}: {
  label: string
  value: string
  onValueChange: (value: string) => void
  options: FilterOption[]
  allLabel?: string
  disabled?: boolean
  contentClassName?: string
  /** A search box at the top, for long lists such as people. */
  searchable?: boolean
  searchPlaceholder?: string
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options

  return (
    <FilterField label={label}>
      <Select
        value={value || NO_CONSTRAINT}
        onValueChange={(next) => onValueChange(next === NO_CONSTRAINT ? '' : next)}
        disabled={disabled}
        // Clear the search on close, or the list looks like options went missing next time.
        onOpenChange={(next) => !next && setQuery('')}
      >
        <SelectTrigger className={FIELD_SELECT}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start" className={cn(FIELD_SELECT_CONTENT, contentClassName)}>
          {searchable && (
            <div className="p-1">
              <Input
                // type="search" because Chrome won't autofill a search input
                // (it was offering saved addresses here). No `name` for the same reason.
                type="search"
                value={query}
                placeholder={searchPlaceholder}
                autoComplete="off"
                // Hides Chrome's built-in clear cross, which no other field has.
                className={cn(FIELD_INPUT, 'h-8!', '[&::-webkit-search-cancel-button]:appearance-none')}
                onChange={(e) => setQuery(e.target.value)}
                // Radix Select's typeahead would otherwise eat the keystrokes,
                // and Space would pick the highlighted option.
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
          )}
          {/* Never filtered away by the search. */}
          <SelectItem className={FIELD_SELECT_ITEM} value={NO_CONSTRAINT}>
            {allLabel}
          </SelectItem>
          {searchable && shown.length === 0 && (
            <p className="px-2 py-3 text-center text-helper text-muted-foreground">No matches.</p>
          )}
          {shown.map((option) => (
            <SelectItem className={FIELD_SELECT_ITEM} key={option.value} value={option.value}>
              {option.flagCode && (
                // Empty alt: the label alongside already carries the meaning.
                <img
                  src={`/flags/${option.flagCode}.png`}
                  alt=""
                  loading="lazy"
                  className="size-4 shrink-0"
                />
              )}
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  )
}
