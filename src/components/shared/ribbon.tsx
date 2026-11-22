import type { ComponentProps, ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { OVERLAY_SURFACE } from '@/components/shared/dialog-form'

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
        'scrollbar-slim flex shrink-0 items-center gap-1 overflow-x-auto overflow-y-hidden rounded-card border border-border bg-card px-2 py-1.5',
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

// A menu opened from the ribbon drops clear of the bar, so it reads as hanging
// from it and not as part of the list underneath. As wide as its longest
// command and no wider.
export const RIBBON_MENU_OFFSET = 14
export const RIBBON_MENU = 'w-auto min-w-44 p-1'
export const RIBBON_MENU_ITEM = 'cursor-pointer gap-2.5 rounded-badge px-2.5 py-1.5 text-label whitespace-nowrap'

/** One command of a ribbon menu. */
export interface RibbonMenuItem {
  icon: LucideIcon
  label: string
  disabled?: boolean
  onSelect: () => void
}

/**
 * A ribbon button that opens a short menu, for commands used less often than
 * the ones with a button of their own. A command the selection rules out is
 * greyed in the menu, as it would be on the ribbon.
 */
export function RibbonMenu({ icon, label, items }: { icon: LucideIcon; label: string; items: RibbonMenuItem[] }) {
  const none = items.every((item) => item.disabled)
  return (
    <DropdownMenu>
      {/* Greyed like any other button when none of its commands apply. The
          trigger is told too: a greyed button alone still opens its menu. */}
      <DropdownMenuTrigger asChild disabled={none}>
        <RibbonButton icon={icon} label={label} menu disabled={none} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={RIBBON_MENU_OFFSET} className={cn(RIBBON_MENU, OVERLAY_SURFACE)}>
        {items.map((item) => (
          <DropdownMenuItem key={item.label} disabled={item.disabled} className={RIBBON_MENU_ITEM} onSelect={item.onSelect}>
            <item.icon size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
