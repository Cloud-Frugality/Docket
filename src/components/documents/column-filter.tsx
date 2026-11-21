import type { ReactNode } from 'react'
import { ListFilter, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FIELD_INPUT, NO_AUTOFILL, OVERLAY_SURFACE } from '@/components/shared/dialog-form'

// The same rows as the drawers' multi-selects: accent fill and a primary bar when ticked.
const MENU_ITEM = cn(
  'text-body py-2 pl-3',
  'before:absolute before:inset-y-2 before:left-1 before:w-0.5 before:rounded-full before:bg-transparent',
  'data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground data-[state=checked]:before:bg-primary',
)

// Quiet until hovered; primary while its column is filtered, so a narrowed list says why.
const trigger = (active: boolean) =>
  cn(
    'flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-badge transition-colors hover:bg-surface-raised',
    active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
  )

/** A column heading with its filter button at the right end. */
export function ColumnHeading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center justify-between gap-1">
      <span className="truncate">{label}</span>
      {children}
    </span>
  )
}

/** Narrows a column to the values ticked. It applies as you tick. */
export function ColumnChoiceFilter({
  label,
  options,
  values,
  onChange,
}: {
  label: string
  options: { value: string; label: string }[]
  values: string[]
  onChange: (values: string[]) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Filter ${label}`} aria-pressed={values.length > 0} className={trigger(values.length > 0)}>
          <ListFilter size={14} strokeWidth={1.5} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn('scrollbar-slim max-h-72 w-56 overflow-y-auto p-1', OVERLAY_SURFACE)}>
        {/* Ticked while nothing is picked; picking it clears the column. */}
        <DropdownMenuCheckboxItem
          checked={values.length === 0}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={() => onChange([])}
          className={MENU_ITEM}
        >
          All
        </DropdownMenuCheckboxItem>
        {options.length > 0 && <DropdownMenuSeparator />}
        {options.map((option) => (
          <DropdownMenuCheckboxItem
            key={option.value}
            checked={values.includes(option.value)}
            // Stays open, so several can be ticked in one go.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onChange(on ? [...values, option.value] : values.filter((v) => v !== option.value))}
            className={MENU_ITEM}
          >
            <span className="truncate">{option.label}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Narrows the list by what is typed. It applies as you type. */
export function ColumnTextFilter({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  placeholder: string
  onChange: (value: string) => void
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Filter ${label}`} aria-pressed={!!value} className={trigger(!!value)}>
          <ListFilter size={14} strokeWidth={1.5} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn('w-64 p-2', OVERLAY_SURFACE)}>
        <div className="relative">
          <Search size={14} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={value}
            placeholder={placeholder}
            aria-label={placeholder}
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={100}
            className={cn(FIELD_INPUT, 'h-row px-9')}
            onChange={(e) => onChange(e.target.value)}
          />
          {value && (
            <button
              type="button"
              aria-label="Clear Filter"
              onClick={() => onChange('')}
              className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-badge text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
