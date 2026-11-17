import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { TAG } from '@/lib/ui-classes'

/**
 * The roles currently held, under the multi-select that sets them. Chips make
 * it plain that someone can hold more than one, and each removes itself.
 * Renders nothing while empty, since the field's helper line covers that.
 */
export function RoleChips({
  values,
  options,
  onChange,
  chipClassName,
}: {
  values: string[]
  options: { value: string; label: string }[]
  onChange: (values: string[]) => void
  /** For chips on a surface their own background would vanish into. */
  chipClassName?: string
}) {
  if (values.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {values.map((value) => {
        const label = options.find((o) => o.value === value)?.label ?? value
        return (
          <span key={value} className={cn(TAG, chipClassName)}>
            {label}
            <button
              type="button"
              // Lets the drawer's 38px button rule skip this.
              data-chip-action=""
              aria-label={`Remove ${label}`}
              title={`Remove ${label}`}
              onClick={() => onChange(values.filter((v) => v !== value))}
              className="cursor-pointer rounded-badge text-muted-foreground transition-colors hover:text-error"
            >
              <X size={12} strokeWidth={1.5} />
            </button>
          </span>
        )
      })}
    </div>
  )
}
