import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// One height and size for every pager button. text-body overrides size="sm"'s text size.
const PAGER_BUTTON = 'h-8 text-body font-normal'
// A fixed width so Next matches the longer Previous.
const PAGER_NAV = 'w-20'

// A seven-slot window with ellipses.
function buildPageWindow(current: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  if (current <= 4) return [1, 2, 3, 4, 5, null, total]
  if (current >= total - 3) return [1, null, total - 4, total - 3, total - 2, total - 1, total]
  return [1, null, current - 1, current, current + 1, null, total]
}

export function Pager({
  page,
  totalPages,
  onPageChange,
}: {
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  if (totalPages <= 1) return null
  const items = buildPageWindow(page, totalPages)

  return (
    // header-after-cards fades the pager in once the cards above have entered.
    // Page changes don't remount it, so that only plays on load.
    <div className="header-after-cards flex items-center gap-1">
      {/* h-8 on every button, since size="sm" alone is a pixel shorter than the page numbers. */}
      <Button variant="outline" size="sm" className={cn(PAGER_BUTTON, PAGER_NAV)} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </Button>
      {items.map((p, i) =>
        p === null ? (
          <span key={`ellipsis-${i}`} className="px-1 text-label text-muted-foreground">
            …
          </span>
        ) : (
          <Button
            key={p}
            size="sm"
            variant={p === page ? 'default' : 'outline'}
            className={cn(PAGER_BUTTON, 'w-8 p-0')}
            onClick={() => onPageChange(p)}
          >
            {p}
          </Button>
        ),
      )}
      <Button variant="outline" size="sm" className={cn(PAGER_BUTTON, PAGER_NAV)} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
        Next
      </Button>
    </div>
  )
}
