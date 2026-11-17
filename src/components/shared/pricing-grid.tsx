import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FIELD_SELECT_CONTENT, FIELD_SELECT_ITEM } from '@/components/shared/dialog-form'
import { formatMoneyInput } from '@/lib/format'

// Borderless controls that fill a pricing grid's cell, so the table's own
// rules do all the drawing.

// Pricing grids run for years, so the year list spans ten years either way.
const YEAR_NOW = new Date().getFullYear()
export const CAL_START = new Date(YEAR_NOW - 10, 0, 1)
export const CAL_END = new Date(YEAR_NOW + 10, 11, 31)

// A select with no chrome of its own, filling the cell. The dark: variants are
// needed because the primitive's dark: backgrounds would otherwise tint the
// cell. border-transparent rather than border-0 so the focus border doesn't
// shift anything by a pixel.
export const SEAMLESS_SELECT = cn(
  'h-full w-full data-[size=default]:h-full rounded-none border border-transparent bg-transparent dark:bg-transparent px-3 text-body shadow-none',
  'hover:bg-row-hover data-[state=open]:bg-row-hover dark:hover:bg-row-hover',
  'focus:border-ring focus:ring-0 focus-visible:ring-0 data-[state=open]:border-ring',
  // Disabled means read-only here, so hide the caret on a menu that can't open.
  'disabled:[&>svg]:hidden',
)

export function GradeSelect({
  value,
  placeholder,
  options,
  onChange,
  /** Keeps the control's look on read-only surfaces rather than swapping in plain text. */
  disabled = false,
}: {
  value: string
  placeholder: string
  options: readonly string[]
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={SEAMLESS_SELECT}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className={FIELD_SELECT_CONTENT}>
        {options.map((o) => (
          <SelectItem key={o} value={o} className={FIELD_SELECT_ITEM}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// A currency field filling the cell: the symbol on the left, the figure right-aligned.
export function RateInput({
  value,
  onChange,
  disabled = false,
  symbol,
}: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  /** The currency's symbol, from CURRENCY_SYMBOLS. */
  symbol: string
}) {
  return (
    // A label so the whole cell is a click target that focuses the input.
    <label
      className={cn(
        'flex h-full w-full items-center justify-end border border-transparent px-3 transition-colors',
        !disabled && 'focus-within:border-ring focus-within:bg-row-hover',
      )}
    >
      {/* The symbol is pinned left so it doesn't slide about as digits are
          typed, and the units line up down the column. Kept in one baseline
          group so the symbol doesn't sit a few pixels high. */}
      <span className="flex w-full items-baseline justify-between gap-1">
        <span className="shrink-0 text-body text-muted-foreground">{symbol}</span>
        {/* Text, not number, because a number input goes blank when given a
            grouped value like "1 300". Callers parse it back with parseMoneyInput. */}
        <Input
          type="text"
          inputMode="decimal"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(formatMoneyInput(e.target.value))}
          className={cn(
            'h-auto w-full min-w-0 rounded-none border-0 bg-transparent p-0 text-right text-body/none tabular-nums shadow-none md:text-body dark:bg-transparent',
            // The primitive's disabled backgrounds are their own variant groups,
            // so they need overriding separately.
            'disabled:bg-transparent dark:disabled:bg-transparent',
            'focus-visible:ring-0 aria-invalid:ring-0 dark:aria-invalid:ring-0',
            '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
          )}
        />
      </span>
    </label>
  )
}
