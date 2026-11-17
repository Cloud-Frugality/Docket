import { useEffect, useRef, useState } from 'react'
import { CirclePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FilterField } from '@/components/shared/filter-drawer'
import { StatusDot, type StatusTone } from '@/components/shared/status-dot'

// Shared chrome for the create/edit dialogs, matching the sign-in card. The
// overrides rely on cn()'s extended tailwind-merge config in src/lib/utils.ts
// to strip the vendored primitives' classes, so check there before renaming a token.

// Radix keeps the dialog mounted until the close animation ends, so the exit always plays.
export const DIALOG_CONTENT = cn(
  'gap-0 overflow-hidden rounded-card border border-border bg-card p-0 text-card-foreground ring-0 sm:max-w-[640px]',
  // Centred with inset-0 and auto margins rather than a translate: a transform
  // can land an odd-sized dialog on a half-pixel and blur every 1px border.
  'inset-0 m-auto h-fit translate-x-0 translate-y-0',
  'data-open:zoom-in-75 data-open:duration-600 data-open:ease-out',
  'data-closed:zoom-out-75 data-closed:duration-300 data-closed:ease-in',
)

/**
 * A captioned rule across a group of fields in a form drawer. The label should
 * name the fields under it ("Dates and Timing"), not ask a question.
 */
export function FormSection({ label }: { label: string }) {
  return (
    <div className="col-span-2 mt-2 flex items-center gap-2">
      <span className="text-eyebrow leading-none tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}

export const DIALOG_TITLE = 'text-dialog-heading leading-none font-normal'
export const DIALOG_DESCRIPTION = 'text-body text-muted-foreground'

// Hover is gated on :not(:focus) because the hover rule comes later in the
// sheet and would otherwise grey out the blue focus border. aria-invalid keeps
// the blue border with no ring, overriding the primitive's red.
export const FIELD_INPUT = cn(
  'text-body md:text-body bg-input-bg dark:bg-input-bg',
  'not-focus:hover:border-input-hover focus-visible:ring-0',
  // The dark: copies are needed because the primitive's dark:aria-invalid rule
  // is more specific than the unprefixed override.
  'aria-invalid:ring-0 aria-invalid:border-ring',
  'dark:aria-invalid:ring-0 dark:aria-invalid:border-ring',
)

// The height has to carry the primitive's data-[size=default] variant, or its
// own data-[size=default]:h-8 wins.
export const FIELD_SELECT = cn(
  'w-full data-[size=default]:h-[42px] rounded-input text-body',
  'bg-input-bg dark:bg-input-bg hover:bg-input-bg dark:hover:bg-input-bg',
  // A trigger is a button, so a click never matches :focus-visible. :focus and
  // the open state give it the blue border instead.
  'not-focus:hover:border-input-hover',
  'focus:border-ring focus:ring-0 focus-visible:ring-0 data-[state=open]:border-ring',
  'aria-invalid:ring-0 aria-invalid:border-ring',
  'dark:aria-invalid:ring-0 dark:aria-invalid:border-ring',
)

// The orange "required field missing" hint from the auth screens. It only
// shows once a blocked submit sets the field's invalid flag, and it overrides
// the blue aria-invalid border.
const FIELD_INVALID = 'aria-invalid:border-warning/45 dark:aria-invalid:border-warning/45'
export const FIELD_INVALID_INPUT = cn(FIELD_INVALID, 'placeholder:text-warning/70')
// Radix marks the select's resting placeholder with data-placeholder.
export const FIELD_INVALID_SELECT = cn(FIELD_INVALID, 'data-placeholder:text-warning/70')
// Picker triggers have no aria-invalid rule of their own, so this is a plain border.
export const FIELD_INVALID_PICKER = 'border-warning/45'

/**
 * The surface for every floating layer: selects, popovers, menus. The default
 * --popover is close enough to the drawer's card to vanish into it, so this
 * uses a darker ground, a bright edge and a shadow together. The primitive's
 * ring is dropped or it doubles up with the border.
 */
export const OVERLAY_SURFACE =
  'bg-surface-overlay! border border-surface-overlay-edge shadow-overlay ring-0'

export const POPOVER_PANEL = cn('rounded-card p-0', OVERLAY_SURFACE)

// Chrome ignores autocomplete="off" on fields it thinks it recognises, but it
// treats an unknown token as off, so this is that.
export const NO_AUTOFILL = 'off-no-autofill'

// Spinner arrows suit a stepper, not an amount somebody types.
export const NO_SPINNER =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

// The buttons live in ui-classes so the sign-in path can use them without
// pulling in this module's date picker. Re-exported for existing callers.
export { BUTTON_CANCEL, BUTTON_SAVE } from '@/lib/ui-classes'

// Capped so long lists like countries scroll in place.
export const FIELD_SELECT_CONTENT = cn('max-h-72', OVERLAY_SURFACE)

export const FIELD_SELECT_ITEM = cn(
  // Square, because rounded corners on a full-width row leave little wedges of
  // the menu showing around the hover fill.
  'text-body rounded-none py-2 pl-3',
  'before:absolute before:inset-y-2 before:left-1 before:w-0.5 before:rounded-full before:bg-transparent',
  'data-checked:bg-accent data-checked:text-accent-foreground data-checked:before:bg-primary',
)

// Dialogs reset their state each time they open, rather than being keyed by
// id, so the close animation isn't cut short by an unmount. The callback sits
// in a ref so the effect can depend on `open` alone. A form that fills from
// data passes `ready`, so it fills once the data is in rather than empty.
export function useResetOnOpen(open: boolean, reset: () => void, ready = true) {
  const resetRef = useRef(reset)
  resetRef.current = reset
  const live = open && ready
  useEffect(() => {
    if (live) resetRef.current()
  }, [live])
}

export type SelectFieldOption = { value: string; label: string; flagCode?: string }

// No real id looks like this, so the create row can't collide with an option.
const SELECT_CREATE = '__create__'

// A labelled single-select. A flagCode on an option shows its country flag.

export function SelectField({
  id,
  required,
  label,
  placeholder,
  value,
  invalid,
  options,
  onChange,
  disabled,
  tones,
  contentClassName,
  onCreate,
  createLabel,
  searchable = false,
  searchPlaceholder = 'Search',
}: {
  id?: string
  label: string
  placeholder?: string
  required?: boolean
  value: string | undefined
  /** Set after a blocked save to show the orange hint. */
  invalid?: boolean
  options: readonly string[] | readonly SelectFieldOption[]
  onChange: (value: string) => void
  disabled?: boolean
  /** Gives each option a leading status dot in the mapped tone. */
  tones?: Record<string, StatusTone>
  contentClassName?: string
  /** Adds a "New ..." row so people can create a missing option without leaving the form. */
  onCreate?: () => void
  /** Defaults to the field's label. */
  createLabel?: string
  /** A search box at the top, for long lists. Behaves like FilterSelect's. */
  searchable?: boolean
  searchPlaceholder?: string
}) {
  const items: SelectFieldOption[] = (options as readonly (string | SelectFieldOption)[]).map((o) =>
    typeof o === 'string' ? { value: o, label: o } : o,
  )
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle ? items.filter((o) => o.label.toLowerCase().includes(needle)) : items
  return (
    <FilterField label={label} required={required}>
      <Select
        value={value || undefined}
        // The create row is a real SelectItem so Radix closes the list as
        // usual. It's caught here before it reaches onChange.
        onValueChange={(v) => (v === SELECT_CREATE ? onCreate?.() : onChange(v))}
        disabled={disabled}
        // Clear the search on close, or the list looks like options went missing next time.
        onOpenChange={(next) => !next && setQuery('')}
      >
        {/* Height set here rather than with a blanket [&_button] rule, which
            would also clamp sibling buttons. */}
        <SelectTrigger
          id={id}
          aria-invalid={invalid || undefined}
          className={cn(FIELD_SELECT, 'data-[size=default]:h-row', invalid && FIELD_INVALID_SELECT)}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent position="popper" align="start" className={cn(FIELD_SELECT_CONTENT, contentClassName)}>
          {searchable && (
            <div className="p-1">
              <Input
                // type="search" because Chrome won't autofill a search input.
                // No `name` for the same reason.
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
          {/* First in the list so nobody has to scroll to find it. Not tinted,
              since colour here means status. */}
          {onCreate && (
            <>
              <SelectItem value={SELECT_CREATE} className={FIELD_SELECT_ITEM}>
                <span className="flex items-center gap-2">
                  <CirclePlus size={14} strokeWidth={1.5} className="shrink-0" />
                  {createLabel ?? `New ${label}`}
                </span>
              </SelectItem>
              {/* No margin, so the row's hover fill meets the rule. */}
              {shown.length > 0 && <div className="border-t border-surface-overlay-edge" />}
            </>
          )}
          {searchable && shown.length === 0 && (
            <p className="px-2 py-3 text-center text-helper text-muted-foreground">No matches.</p>
          )}
          {shown.map((o) => (
            <SelectItem key={o.value} value={o.value} className={FIELD_SELECT_ITEM}>
              {o.flagCode && (
                // Empty alt: the label alongside already carries the meaning.
                <img src={`/flags/${o.flagCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />
              )}
              {tones ? <StatusDot tone={tones[o.value] ?? 'neutral'} label={o.label} className="gap-2.5" /> : o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  )
}

// Radix portals popover content to the body, so clicking a day in a date
// picker inside a filter popover counts as clicking outside the filter and
// closes it. Pass this to the parent's onInteractOutside to ignore clicks
// inside a nested popper.
export function ignoreNestedPopoverInteraction(event: { target: EventTarget | null; preventDefault: () => void }) {
  const target = event.target as HTMLElement | null
  if (target?.closest?.('[data-radix-popper-content-wrapper]')) {
    event.preventDefault()
  }
}

/**
 * A read-only value shaped like an input so it lines up with fields beside it.
 * Used instead of a disabled input, which looks like something you could enable.
 */
export function ReadOnlyValue({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-row items-center rounded-input border border-input bg-input-bg px-3 text-body text-muted-foreground">
      {children}
    </div>
  )
}
