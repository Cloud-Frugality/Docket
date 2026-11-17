import { NO_FILTERS, type ReportFilters } from '@/components/reports/chart-scaffolding'
import { prefStorage } from '@/lib/storage-consent'

/**
 * Saved filters are spread over NO_FILTERS so a filter dimension added later
 * still gets its empty default instead of coming back undefined.
 */
export function loadSavedFilters(key: string): ReportFilters {
  try {
    const raw = prefStorage.getItem(key)
    return raw ? { ...NO_FILTERS, ...(JSON.parse(raw) as Partial<ReportFilters>) } : NO_FILTERS
  } catch {
    return NO_FILTERS
  }
}

export function loadSavedChartFilters(key: string): Record<string, ReportFilters> {
  try {
    const raw = prefStorage.getItem(key)
    if (!raw) return {}
    return Object.fromEntries(
      Object.entries(JSON.parse(raw) as Record<string, Partial<ReportFilters>>).map(([id, f]) => [
        id,
        { ...NO_FILTERS, ...f },
      ]),
    )
  } catch {
    return {}
  }
}

export function persistFilters(key: string, value: unknown) {
  try {
    prefStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the filters just won't be kept.
  }
}
