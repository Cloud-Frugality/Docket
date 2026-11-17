import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// A ruled label | value row for cards. The label cell carries the right border
// so the rule runs unbroken down every row. Wrap a run of these in a
// `-mx-4 flex flex-col divide-y divide-border` div to bleed the rules to the card edges.
export function FieldRow({
  label,
  children,
  cols = 'grid-cols-[128px_1fr]',
  align = 'center',
  valueClassName,
  labelClassName,
  dense,
}: {
  label: string
  children: ReactNode
  cols?: string
  align?: 'center' | 'left'
  valueClassName?: string
  labelClassName?: string
  dense?: boolean
}) {
  return (
    <div className={cn('grid items-stretch', cols)}>
      <span className={cn('flex items-center border-r border-border pr-2 pl-4', dense ? 'py-2' : 'py-2.5', labelClassName)}>{label}</span>
      <div
        className={cn(
          // min-h keeps short values the same height as rows with a taller control.
          'flex min-w-0 items-center px-2.5',
          dense ? 'min-h-8 py-2' : 'min-h-9 py-2.5',
          align === 'center' ? 'justify-center' : 'justify-start',
          valueClassName,
        )}
      >
        {children}
      </div>
    </div>
  )
}
