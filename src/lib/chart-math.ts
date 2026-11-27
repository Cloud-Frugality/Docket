// Chart math kept apart from the chart components so it can be unit-tested
// without loading Recharts or the Supabase client. Nothing here may import
// React, a hook, or anything under components/.

/** The label a pie's folded remainder wears. An aggregate, not an identity, so
 *  it takes the muted track tone rather than a ramp hue. */
export const OTHER_SLICE = 'Other'

// The ramp has eight hues, so a ninth slice would repeat the first one's
// colour. Past `max` slices the smallest fold into "Other". Input order is kept
// when nothing folds.
export function foldSmallest(rows: { label: string; value: number }[], max = 8): { label: string; value: number }[] {
  if (rows.length <= max) return rows
  const sorted = [...rows].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
  const kept = sorted.slice(0, max - 1)
  const other = sorted.slice(max - 1).reduce((sum, r) => sum + r.value, 0)
  return [...kept, { label: OTHER_SLICE, value: other }]
}
