import type { ReactNode } from 'react'
import { parseISO } from 'date-fns'
import type { Client } from '@/types/entities'

// The charts' filter logic, kept apart from chart-scaffolding (which re-exports
// it) because the components pull in the Supabase client and couldn't be
// unit-tested.

// A chart's own filter override. `filters` is what the chart applies (its
// override, else the page filters); `active` lights its icon; `onReset` drops
// the override.
export type ChartFilter = {
  filters: ReportFilters
  onChange: (patch: Partial<ReportFilters>) => void
  active: boolean
  onReset?: () => void
}

// The filter dimensions a chart responds to. Its drawer shows only these, so a
// control that would do nothing never appears.
export type FilterDim = 'client' | 'industry' | 'date'
export const ALL_DIMS: FilterDim[] = ['client', 'industry', 'date']

// What the card header needs from a filter: whether the chart is narrowed, and
// how to render, test, clear and commit a working draft. Null hides the icon.
// Generic so the card doesn't care which filter vocabulary applies.
export type CardFilter<T = unknown> = {
  active: boolean
  /** The applied filter the drawer seeds its working draft from on open. */
  value: T
  render: (draft: T, setDraft: (next: T) => void) => ReactNode
  /** Whether the draft has any of this chart's dims set (enables Clear). */
  isFiltered: (draft: T) => boolean
  /** The draft with this chart's dims reset, for Clear. */
  clear: (draft: T) => T
  /** Commit the draft, for Apply. */
  onApply: (draft: T) => void
  onReset?: () => void
} | null

// The ReportFilters fields each dim owns.
export const REPORT_DIM_FIELDS: Record<FilterDim, (keyof ReportFilters)[]> = {
  client: ['clientIds'],
  industry: ['industries'],
  date: ['from', 'to'],
}

// True when any of `dims` is set. A dim counts as set when one of its fields is
// a non-empty array, a true boolean, or a non-empty string.
export function dimActive<F, D extends string>(
  filters: F,
  dims: D[],
  dimFields: { [K in D]: (keyof F)[] },
): boolean {
  return dims.some((d) =>
    dimFields[d].some((key) => {
      const v = filters[key]
      return Array.isArray(v) ? v.length > 0 : typeof v === 'boolean' ? v : v !== ''
    }),
  )
}

export function clearFilterDims<F extends object, D extends string>(
  filters: F,
  dims: D[],
  dimFields: { [K in D]: (keyof F)[] },
  empty: F,
): F {
  const cleared = { ...filters }
  for (const d of dims) for (const key of dimFields[d]) Object.assign(cleared, { [key]: empty[key] })
  return cleared
}

// No dims at all hides the filter icon.
export function buildCardFilter<F extends object, D extends string>({
  active,
  value,
  dims,
  dimFields,
  empty,
  render,
  onApply,
  onReset,
}: {
  active: boolean
  value: F
  dims: D[]
  dimFields: { [K in D]: (keyof F)[] }
  empty: F
  render: (draft: F, setDraft: (next: F) => void) => ReactNode
  onApply: (draft: F) => void
  onReset?: () => void
}): CardFilter<F> {
  if (dims.length === 0) return null
  return {
    active,
    value,
    render,
    isFiltered: (draft) => dimActive(draft, dims, dimFields),
    clear: (draft) => clearFilterDims(draft, dims, dimFields, empty),
    onApply,
    onReset,
  }
}

// A one-sided range is open on the missing side; treating it as today would
// invert the window when only `to` is set. No range at all means now.
export function filterRange(filters: Pick<ReportFilters, 'from' | 'to'>): { start: Date; end: Date } {
  const today = new Date()
  return {
    start: filters.from ? parseISO(filters.from) : filters.to ? new Date(0) : today,
    end: filters.to ? parseISO(filters.to) : filters.from ? new Date(8.64e15) : today,
  }
}

// Page-level filters. Empty means not filtering on that dimension; each chart
// applies the ones that make sense for its data.
export interface ReportFilters {
  /** Empty means every client. */
  clientIds: string[]
  /** Empty means every industry. */
  industries: string[]
  from: string
  to: string
}

export const NO_FILTERS: ReportFilters = { clientIds: [], industries: [], from: '', to: '' }

// Client-level dimensions, for charts that aggregate per client.
export function clientMatches(client: Pick<Client, 'id' | 'industry'>, filters: ReportFilters) {
  return (
    (filters.clientIds.length === 0 || filters.clientIds.includes(client.id)) &&
    (filters.industries.length === 0 || filters.industries.includes(client.industry))
  )
}
