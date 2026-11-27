import type { ReactNode } from 'react'

/** The card half of a chart template: what the frame says, not what it draws.
 *  Passed straight through to ChartCard. A template is a chart's look with the
 *  data taken out, so nothing under templates/ may import a data hook or a
 *  domain type. */
export interface ChartFrameProps {
  title: string
  subtitle: string
  loading?: boolean
  /** Copy over the empty silhouette; the default is EmptyChart's own. */
  emptyMessage?: ReactNode
  className?: string
}
