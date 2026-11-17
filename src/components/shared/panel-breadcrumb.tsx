import { Fragment } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PANEL_HEADING } from '@/lib/ui-classes'
import { Button } from '@/components/ui/button'

export interface Crumb {
  label: string
  /** Jumps back to this level. Ignored on the last crumb. */
  onClick?: () => void
}

// A drill-down pane's heading as the full trail, so you can see how you got
// here and jump back to any level, not just one step.
export function PanelBreadcrumb({
  crumbs,
  className,
  variant = 'trail',
}: {
  crumbs: Crumb[]
  className?: string
  /** 'back' shows a button to the level above and the current level as a
   *  heading under the toolbar. The caller's header row must flex-wrap. */
  variant?: 'trail' | 'back'
}) {
  if (variant === 'back') {
    const current = crumbs[crumbs.length - 1]
    const parent = crumbs.slice(0, -1).reverse().find((c) => c.onClick)
    return (
      // Fragments rather than a wrapper, so the caller's wrapping header row
      // places them. The heading drops under the buttons with order-last.
      <>
        {parent && (
          <Button size="sm" className="h-8 shrink-0 rounded-badge px-5 text-button font-normal" onClick={parent.onClick}>
            <ChevronLeft size={14} />
            {parent.label}
          </Button>
        )}
        <h2 aria-current="page" className={cn('order-last min-w-0 basis-full truncate text-trail-heading font-medium', className)}>
          {current?.label}
        </h2>
      </>
    )
  }
  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
      <ol className={cn(PANEL_HEADING, 'flex min-w-0 items-center gap-2 overflow-hidden')}>
        {crumbs.map((crumb, i) => {
          const isCurrent = i === crumbs.length - 1
          return (
            <Fragment key={`${crumb.label}-${i}`}>
              {i > 0 && (
                <li aria-hidden className="shrink-0 text-muted-foreground">
                  <ChevronRight size={14} strokeWidth={1.5} />
                </li>
              )}
              {/* The current crumb keeps its full name and the ancestors
                  truncate around it, longest first, down to min-w-8. The current
                  one only truncates once nothing else can give. */}
              <li className={isCurrent ? 'min-w-0 max-w-full shrink-0' : 'min-w-8 shrink'}>
                {isCurrent || !crumb.onClick ? (
                  <span aria-current="page" className="block truncate">
                    {crumb.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    title={crumb.label}
                    className="block w-full cursor-pointer truncate text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {crumb.label}
                  </button>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
