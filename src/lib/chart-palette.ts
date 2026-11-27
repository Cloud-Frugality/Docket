// The chart colours for the whole app. Plain token references with no React,
// so chart modules and plain-DOM panels can both read them.
//
// CHART_SERIES is identity: categories that only need telling apart. Charts
// take a prefix of this list, in order. Red, amber and green mean status and
// are never used as a category.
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

/** The categorical colour for position `i`, cycling past eight. */
export function seriesColor(i: number): string {
  return CHART_SERIES[i % CHART_SERIES.length]
}
