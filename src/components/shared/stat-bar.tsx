import { cn } from '@/lib/utils'

/**
 * Red, amber and green mean status. A call site names the kind of number it
 * shows and the bands for that kind live here, so no card picks its own
 * thresholds. Zero always paints the track red, since a zero-width fill can't
 * show anything. For "nothing was required" (0 of 0) pass no value at all.
 *
 *   coverage     How much of a requirement is met. Under 50 red, 50 to 74
 *                amber, 75 to 100 green, over 100 amber (spend beyond plan).
 *   margin       Under 10 red, 10 to 24 amber, 25 and up green.
 *   utilisation  How booked one person is. Under 50 red, 50 to 74 amber,
 *                75 up to `limit` green, over `limit` red (overbooked).
 */
export type StatKind = 'coverage' | 'margin' | 'utilisation'

const BANDS: Record<StatKind, { good: number; warn: number }> = {
  coverage: { good: 75, warn: 50 },
  margin: { good: 25, warn: 10 },
  utilisation: { good: 75, warn: 50 },
}

interface StatBarProps {
  value: number // 0-100, above 100 reads as over
  kind: StatKind
  /** Utilisation only: the person's availability. */
  limit?: number
  className?: string
}

// The tones match the charts' status colours, so a card and a chart agree on what green means.
export function StatBar({ value, kind, limit, className }: StatBarProps) {
  const clamped = Math.min(100, Math.max(0, value))
  const { good, warn } = BANDS[kind]

  const over =
    kind === 'utilisation' ? limit !== undefined && value > limit : kind === 'coverage' && value > 100

  // Zero is the one case a fill can't draw, so the track shows it.
  const emptyDanger = clamped === 0

  const tone = over
    ? kind === 'utilisation'
      ? 'bg-error'
      : 'bg-warning'
    : clamped >= good
    ? 'bg-success'
    : clamped >= warn
    ? 'bg-warning'
    : 'bg-error'

  return (
    <div className={cn('h-1.5 w-full max-w-[88px] rounded-full', emptyDanger ? 'bg-error/80' : 'bg-stat-track', className)}>
      <div className={cn('h-full rounded-full transition-[width]', tone)} style={{ width: `${clamped}%` }} />
    </div>
  )
}
