import type { ComponentProps, ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A single-line command bar across the top of a page: groups of icon and
 * label buttons with a rule between groups. It scrolls sideways rather than
 * wrapping, so the page under it never moves.
 */
export function Ribbon({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={cn(
        'scrollbar-slim flex shrink-0 items-center gap-1 overflow-x-auto rounded-card border border-border bg-card px-2 py-1.5',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-0.5 border-l border-border pl-1 first:border-l-0 first:pl-0">
      {children}
    </div>
  )
}

export function RibbonButton({
  icon: Icon,
  label,
  active,
  menu,
  className,
  ...props
}: {
  icon: LucideIcon
  label: string
  /** Held down, as the view in use is. */
  active?: boolean
  /** Opens a menu, so it carries a chevron. */
  menu?: boolean
} & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-badge px-2.5 text-label whitespace-nowrap text-foreground transition-colors',
        'hover:bg-surface-raised disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent',
        active && 'bg-surface-raised',
        className,
      )}
      {...props}
    >
      <Icon size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
      {label}
      {menu && <ChevronDown size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />}
    </button>
  )
}
