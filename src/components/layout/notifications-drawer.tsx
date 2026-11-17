import type { ComponentType } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import { EmptyState } from '@/components/shared/empty-state'
import { BUTTON_SAVE } from '@/components/shared/dialog-form'
import { cn } from '@/lib/utils'

/** One source of things waiting on the signed-in user. */
export interface NotificationRow {
  key: string
  icon: ComponentType<{ size?: number | string; strokeWidth?: number | string; className?: string }>
  label: string
  /** One line saying what the count is counting. */
  hint: string
  count: number
  onOpen: () => void
}

/**
 * The notification centre, one row per source. The shell computes the counts
 * and hands them in. Empty rows are still listed, muted, because a missing
 * source reads as a broken bell rather than an empty queue.
 */
export function NotificationsDrawer({
  open,
  onOpenChange,
  rows,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: NotificationRow[]
}) {
  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Notifications"
      subtitle="Everything waiting on you, by source."
      width={448}
      footer={
        // Browse surface: nothing here commits, so the single Done stands.
        <SheetFooter className="flex-row items-center justify-end border-t border-border px-5 py-4">
          <Button type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </SheetFooter>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {rows.length === 0 ? (
          <EmptyState
            title="Nothing to watch."
            hint="Sources appear here as the features behind them are switched on."
          />
        ) : (
          rows.map(({ key, icon: Icon, label, hint, count, onOpen }) => (
            <button
              key={key}
              type="button"
              onClick={onOpen}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-row-hover',
                count === 0 && 'opacity-60',
              )}
            >
              <Icon size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-foreground">{label}</span>
                <span className="block truncate text-helper text-muted-foreground">{hint}</span>
              </span>
              {count > 0 && (
                <span className="rounded-pill bg-error px-2 py-0.5 text-helper tabular-nums text-background">
                  {count > 99 ? '99+' : count}
                </span>
              )}
              <ChevronRight size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
            </button>
          ))
        )}
      </div>
    </AppSheet>
  )
}
