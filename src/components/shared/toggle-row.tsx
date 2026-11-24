import { useId, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import { SWITCHED_OFF } from '@/lib/ui-classes'

/**
 * One switchable setting, label on the left and switch on the right. The label
 * is paired with the switch so clicking the words toggles it too. Switched
 * off, the whole row sits back a little.
 */
export function ToggleRow({
  icon: Icon,
  leadingIcon: LeadingIcon,
  label,
  description,
  checked,
  onCheckedChange,
  disabled = false,
  className,
}: {
  /** Sits on the label's line rather than centred on the row, so it stays beside the name. */
  icon?: LucideIcon
  /** A larger primary icon centred on the left of the row, as on Add to Team. */
  leadingIcon?: LucideIcon
  label: string
  /** One line on what switching it off does. */
  description?: ReactNode
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <div
      className={cn(
        'flex items-start justify-between rounded-card border border-border bg-surface-raised px-4 py-3',
        // The whole row answers the cursor, since the whole row is clickable.
        'transition-[color,border-color,opacity] hover:border-input-hover',
        !checked && SWITCHED_OFF,
        LeadingIcon ? 'gap-3 py-3.5' : 'gap-4',
        className,
      )}
    >
      {LeadingIcon && <LeadingIcon size={18} strokeWidth={1.5} className="shrink-0 self-center text-primary" />}
      <span className="flex min-w-0 flex-1 items-start gap-2.5">
        {Icon && <Icon size={14} strokeWidth={1.5} className="mt-1 shrink-0 text-muted-foreground" />}
        {/* pb-2 spacing to match the Privacy and Storage cards. */}
        {/* The leading-icon row sits tighter, matching Add to Team. */}
        <span className={cn('flex min-w-0 flex-col', LeadingIcon && 'gap-0.5')}>
          <label htmlFor={id} className={cn('w-fit cursor-pointer text-body text-foreground', !LeadingIcon && 'pb-2')}>
            {label}
          </label>
          {description && <span className={cn('text-helper text-muted-foreground', !LeadingIcon && 'pb-2')}>{description}</span>}
        </span>
      </span>
      {/* mt-0.5 keeps the switch on the label's line as the description wraps. */}
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className={cn('shrink-0', LeadingIcon ? 'self-center' : 'mt-0.5')}
      />
    </div>
  )
}
