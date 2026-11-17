import type { ReactNode } from 'react'
import { StatBar, type StatKind } from '@/components/shared/stat-bar'

// A card's metrics band, full-bleed: -mx-4 cancels the card's padding so the
// borders reach its edges. One equal column per cell, however many there are.
export function MetricsBand({ children }: { children: ReactNode }) {
  return <div className="-mx-4 grid grid-flow-col auto-cols-fr divide-x divide-border border-y border-border">{children}</div>
}

// Leave out `percent` for cells with no 0-100 reading. `kind` picks the rule
// that colours the bar (see stat-bar.tsx), so a cell never picks its own thresholds.
export function MetricsBandCell({
  value,
  label,
  percent,
  kind = 'coverage',
  limit,
}: {
  value: ReactNode
  label: string
  percent?: number
  /** Coverage by default, since most cells show how much of a requirement is met. */
  kind?: StatKind
  /** Utilisation only: the availability the bar is measured against. */
  limit?: number
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-3 py-4">
      {/* leading-none so the stack centres on the digits rather than reading top-heavy. */}
      <span className="text-metric leading-none">{value}</span>
      {/* A cell without a bar keeps the bar's row, so captions line up across the band. */}
      {percent !== undefined ? (
        <StatBar value={percent} kind={kind} limit={limit} />
      ) : (
        <div aria-hidden className="h-1.5" />
      )}
      <span className="text-eyebrow leading-none tracking-wide uppercase">{label}</span>
    </div>
  )
}
