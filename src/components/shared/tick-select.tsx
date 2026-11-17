import { cn } from '@/lib/utils'

// The round selector: filled when on, outlined when off, so "picked" reads
// the same everywhere. Always a dot rather than a tick, since a tick in a
// circle looks like a checkbox in the wrong shape. `role` carries the real
// semantics. The click doesn't bubble, or a card's own onClick would toggle it back.
export function TickSelect({
  checked,
  onSelect,
  label,
  role = 'checkbox',
  disabled = false,
  className,
}: {
  checked: boolean
  onSelect: () => void
  label: string
  role?: 'radio' | 'checkbox'
  /** Read-only. The mark still shows at full strength. */
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
      className={cn(
        // A 0.5px border, since a full pixel looks heavy on a circle this small.
        'flex size-4 shrink-0 items-center justify-center rounded-full border-[0.5px] transition-colors not-disabled:cursor-pointer',
        checked
          ? 'border-primary bg-primary'
          : 'border-muted-foreground bg-control-bg not-disabled:hover:border-input-hover',
        className,
      )}
    >
      {checked && <span aria-hidden className="size-1.5 rounded-full bg-primary-foreground" />}
    </button>
  )
}
