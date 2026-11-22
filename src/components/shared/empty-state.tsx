import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

// A settled empty result has to say so rather than shimmer forever, and "no
// clients yet" is a different fact from "nothing matches this filter".
// col-span-full so it spans the card grids it sits in.
// With an icon it reads as a place rather than a line of text; `fill` puts it
// in the middle of a pane it has to itself.
export function EmptyState({
  title,
  hint,
  action,
  icon: Icon,
  fill,
}: {
  title: string
  hint?: string
  action?: ReactNode
  icon?: LucideIcon
  fill?: boolean
}) {
  return (
    <div className={cn('col-span-full flex flex-col items-center gap-2 px-6 py-16 text-center', fill && 'min-h-0 flex-1 justify-center')}>
      {Icon && (
        <span aria-hidden className="mb-2 flex size-14 items-center justify-center rounded-pill border border-border bg-surface-raised text-muted-foreground">
          <Icon size={20} strokeWidth={1.25} />
        </span>
      )}
      <p className="text-body text-foreground">{title}</p>
      {hint && <p className="text-helper text-muted-foreground">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
