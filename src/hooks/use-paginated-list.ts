import { useEffect, useMemo, useState } from 'react'
import { PAGE_SIZE } from '@/lib/constants'

// Client-side search and paging for panels whose data arrives as a full snapshot.
export function usePaginatedList<T>(
  items: T[] | undefined,
  matches: (item: T, search: string) => boolean,
  search: string,
  pageSize: number = PAGE_SIZE,
) {
  const [page, setPage] = useState(1)

  const filtered = useMemo(() => {
    const all = items ?? []
    if (!search.trim()) return all
    return all.filter((item) => matches(item, search))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))

  // Clamped for this render, not corrected after it, so narrowing a filter never
  // renders an empty page for a frame before the effect resets it.
  const safePage = Math.min(page, totalPages)

  useEffect(() => {
    if (page > totalPages) setPage(1)
  }, [page, totalPages])

  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return { page: safePage, setPage, totalPages, pageItems, total: filtered.length }
}
