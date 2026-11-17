// The chart colours for the whole app. Plain token references with no React,
// so chart modules and plain-DOM panels can both read them.
//
// A colour does one of two jobs and never borrows from the other:
//
//   CHART_SERIES is identity: categories that only need telling apart.
//   Charts take a prefix of this list, in order.
//
//   SERIES is meaning: booked vs bench, sell vs cost and so on. A status hue
//   used as a category would say something the data doesn't.
//
// The ramp has three measured properties:
//
//   1. Every slot has its own lightness. Colour blindness collapses hue, so
//      lightness is the only channel left and two slots at the same L* look
//      the same.
//
//   2. No two slots share a hue family; they are at least 24 degrees apart.
//
//   3. Nothing looks like a status colour. Every hue stays at least 16 degrees
//      clear of red, amber and green. The olive and khaki slots are the price
//      of that.
//
// The worst pair across all 28, in both themes and under the three common
// colour blindnesses, is dE 11.2. The order is chosen so the first N are the
// best N-colour set, which is why charts take slots from the front rather than
// picking favourites.
export const CHART_SERIES = [
  'var(--color-chart-cat-1)', // teal
  'var(--color-chart-cat-2)', // khaki
  'var(--color-chart-cat-3)', // olive
  'var(--color-chart-cat-4)', // deep blue
  'var(--color-chart-cat-5)', // periwinkle
  'var(--color-chart-cat-6)', // raspberry
  'var(--color-chart-cat-7)', // turquoise
  'var(--color-chart-cat-8)', // mauve
] as const

/** The first `count` categorical colours. Past eight the ramp repeats; a chart
 *  needing more wants grouping, not more hues. */
export function seriesColors(count: number): string[] {
  return Array.from({ length: count }, (_, i) => CHART_SERIES[i % CHART_SERIES.length])
}

/** The categorical colour for position `i`, cycling past eight. */
export function seriesColor(i: number): string {
  return CHART_SERIES[i % CHART_SERIES.length]
}

// The colours that carry meaning. Red, amber and green mean status and nothing
// else, on stat bars and charts alike, so they are never used as a category.
// Positive and negative use the chart-specific tokens, because --success and
// --error are tuned for small marks and look neon across a filled bar.
// No `info` on purpose: --info is blue in light but green in dark, so it would
// clash with the status colours.
export const SERIES = {
  /** The app accent, for a chart with only one series. */
  primary: 'var(--color-primary)',
  /** The good direction: something new, in budget, on plan. */
  success: 'var(--color-chart-positive)',
  /** A second measure read against the first: cost under sell. */
  warning: 'var(--color-warning)',
  /** Absence: bench, unallocated, open. Deliberately near the surface. */
  muted: 'var(--color-stat-track)',
  /** The bad direction: over-booked, shortfall, deleted. */
  negative: 'var(--color-chart-negative)',
} as const
