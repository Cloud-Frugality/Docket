import { Fragment } from 'react'
import { ChevronRight } from 'lucide-react'

/**
 * The breadcrumb over a paged form: every page named, the ones you're not on
 * a link to them.
 */
export function PageTrail<P extends string>({
  pages,
  page,
  onPage,
}: {
  pages: readonly { page: P; label: string }[]
  page: P
  onPage: (page: P) => void
}) {
  return (
    <nav aria-label="Breadcrumb" className="flex shrink-0 items-center gap-1.5 px-5 pt-4 text-helper">
      {pages.map((crumb, i) => (
        <Fragment key={crumb.page}>
          {i > 0 && <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />}
          {crumb.page !== page ? (
            <button
              type="button"
              onClick={() => onPage(crumb.page)}
              // Padded out to a real target, pulled back by the same margin.
              className="-mx-1.5 -my-1 cursor-pointer px-1.5 py-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              {crumb.label}
            </button>
          ) : (
            <span aria-current="page" className="text-foreground">
              {crumb.label}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
