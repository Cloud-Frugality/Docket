import { describe, expect, it } from 'vitest'
import { parseListColumns, storedListColumns } from '../../supabase/functions/_shared/list-columns.ts'

describe('parseListColumns', () => {
  it("takes the list's own columns and form fields, in the order sent", () => {
    expect(parseListColumns(['status', 'custom:matter-no', 'size'])).toEqual({ ok: true, columns: ['status', 'custom:matter-no', 'size'] })
  })
  it("reads nothing as Docket's usual columns, and an empty list as Name alone", () => {
    expect(parseListColumns(null)).toEqual({ ok: true, columns: null })
    expect(parseListColumns([])).toEqual({ ok: true, columns: [] })
  })
  it('refuses a column the list does not have', () => {
    expect(parseListColumns(['name']).ok).toBe(false)
    expect(parseListColumns(['custom:Not A Key']).ok).toBe(false)
    expect(parseListColumns([7]).ok).toBe(false)
    expect(parseListColumns('status').ok).toBe(false)
  })
  it('refuses a column listed twice, and too many', () => {
    expect(parseListColumns(['size', 'size']).ok).toBe(false)
    expect(parseListColumns(Array.from({ length: 21 }, (_, i) => `custom:f${i}`)).ok).toBe(false)
  })
})

describe('storedListColumns', () => {
  it('gives the usual columns for anything unreadable', () => {
    expect(storedListColumns({ nope: true })).toBeNull()
    expect(storedListColumns(['status'])).toEqual(['status'])
  })
})
