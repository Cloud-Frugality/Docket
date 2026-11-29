import { describe, expect, it } from 'vitest'
import { isPastTheEnd, selectAllRows, selectForIds } from '../../supabase/functions/_shared/paging.ts'

/**
 * The helpers every whole-table and long-id-list read goes through.
 * PostgREST stops at 1,000 rows without saying so, and these are what turn
 * that silent truncation into a complete read, so their stopping rule and
 * chunking are worth pinning.
 */

/** A fake query builder over `rows`, honouring range() like PostgREST does. */
function table(failAt?: number) {
  const ranges: Array<[number, number]> = []
  const make = (subset: number[]) => ({
    range(from: number, to: number) {
      ranges.push([from, to])
      if (failAt !== undefined && from >= failAt) return Promise.resolve({ data: null, error: { message: 'boom' } })
      return Promise.resolve({ data: subset.slice(from, to + 1).map((n) => ({ n })), error: null })
    },
  })
  return { make, ranges }
}

describe('selectAllRows', () => {
  it('pages until a short page proves the read is complete', async () => {
    const t = table()
    const { data, error } = await selectAllRows(() => t.make(Array.from({ length: 2500 }, (_, i) => i)))
    expect(error).toBeNull()
    expect(data).toHaveLength(2500)
    expect(t.ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('asks once more after an exactly full page, since a full page proves nothing', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => i)
    const t = table()
    const { data } = await selectAllRows(() => t.make(rows))
    expect(data).toHaveLength(1000)
    expect(t.ranges).toHaveLength(2)
  })

  it('stops on an error and hands back what it already had', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i)
    const t = table(1000)
    const { data, error } = await selectAllRows(() => t.make(rows))
    expect(error?.message).toBe('boom')
    expect(data).toHaveLength(1000)
  })
})

describe('selectForIds', () => {
  it('chunks a long id list so no single request carries all of it', async () => {
    const ids = Array.from({ length: 320 }, (_, i) => `id-${i}`)
    const chunks: string[][] = []
    const { data } = await selectForIds(ids, (chunk) => {
      chunks.push(chunk)
      return { range: () => Promise.resolve({ data: chunk.map((id) => ({ id })), error: null }) }
    })
    expect(chunks.map((c) => c.length)).toEqual([150, 150, 20])
    expect(data).toHaveLength(320)
  })
})

describe('isPastTheEnd', () => {
  it('knows a page asked for past the last row', () => {
    expect(isPastTheEnd({ code: 'PGRST103', message: 'Requested range not satisfiable' })).toBe(true)
  })

  it('leaves every other failure, and success, alone', () => {
    expect(isPastTheEnd({ code: '42P01', message: 'boom' })).toBe(false)
    expect(isPastTheEnd({ message: 'boom' })).toBe(false)
    expect(isPastTheEnd(null)).toBe(false)
  })
})
