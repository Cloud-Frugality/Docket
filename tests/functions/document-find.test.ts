import { describe, expect, it } from 'vitest'
import { findsDue, lastFromDay, MAX_FIND_CONDITIONS, parseFind } from '../../supabase/functions/_shared/document-find.ts'
import { parseListFilters } from '../../supabase/functions/_shared/document-list.ts'
import { UPLOAD_FILE_TYPES } from '../../supabase/functions/_shared/upload-rules.ts'
import { readFileSync } from 'node:fs'

const PERSON = '33333333-3333-4333-8333-333333333333'
const find = (value: unknown) => parseFind(JSON.stringify(value))

describe('parseFind', () => {
  it('is nothing when nothing is sent, or nothing is in it', () => {
    expect(parseFind(null)).toBeNull()
    expect(parseFind('')).toBeNull()
    expect(find({ match: 'all', items: [] })).toBeNull()
    expect(find({ match: 'all', items: [{ match: 'any', items: [] }] })).toBeNull()
  })

  it('reads conditions and a group, tidying their values', () => {
    expect(find({
      match: 'all',
      items: [
        { field: 'name', op: 'contains', values: ['  SOW '] },
        { field: 'status', op: 'anyOf', values: ['Final', 'Signed', 'Final'] },
        { match: 'any', items: [
          { field: 'category', op: 'empty' },
          { field: 'uploadedBy', op: 'noneOf', values: [PERSON] },
        ] },
      ],
    })).toEqual({
      match: 'all',
      items: [
        { field: 'name', op: 'contains', values: ['SOW'] },
        { field: 'status', op: 'anyOf', values: ['Final', 'Signed'] },
        { match: 'any', items: [
          { field: 'category', op: 'empty', values: [] },
          { field: 'uploadedBy', op: 'noneOf', values: [PERSON] },
        ] },
      ],
    })
  })

  it('takes dates as days, a range the right way round, and a number of days back', () => {
    expect(find({ items: [{ field: 'created', op: 'between', values: ['2026-01-01', '2026-01-31'] }] })).toEqual({
      match: 'all', items: [{ field: 'created', op: 'between', values: ['2026-01-01', '2026-01-31'] }],
    })
    expect(find({ items: [{ field: 'created', op: 'last', values: [30] }] })).toEqual({
      match: 'all', items: [{ field: 'created', op: 'last', values: ['30'] }],
    })
    expect(find({ items: [{ field: 'created', op: 'between', values: ['2026-02-01', '2026-01-01'] }] })).toEqual({ error: expect.stringContaining('other way round') })
    expect(find({ items: [{ field: 'created', op: 'on', values: ['2026-02-30'] }] })).toEqual({ error: expect.stringContaining('yyyy-mm-dd') })
    expect(find({ items: [{ field: 'created', op: 'last', values: [0] }] })).toHaveProperty('error')
  })

  it('searches by when a file was sent for approval, last changed and is retained until, as days', () => {
    for (const field of ['submitted', 'modified', 'retainUntil']) {
      expect(find({ items: [{ field, op: 'before', values: ['2026-12-18'] }] })).toEqual({ match: 'all', items: [{ field, op: 'before', values: ['2026-12-18'] }] })
      expect(find({ items: [{ field, op: 'contains', values: ['x'] }] })).toHaveProperty('error')
    }
    expect(find({ items: [{ field: 'retainUntil', op: 'between', values: ['2026-12-24', '2027-01-23'] }] })).toEqual({
      match: 'all', items: [{ field: 'retainUntil', op: 'between', values: ['2026-12-24', '2027-01-23'] }],
    })
  })

  it("searches a category field's answers, by key", () => {
    expect(find({ items: [{ field: 'custom:risk', op: 'contains', values: ['high'] }] })).toEqual({
      match: 'all', items: [{ field: 'custom:risk', op: 'contains', values: ['high'] }],
    })
    expect(find({ items: [{ field: 'custom:Not A Key', op: 'anyOf', values: ['x'] }] })).toHaveProperty('error')
  })

  it('refuses what it cannot search', () => {
    expect(find({ items: [{ field: 'colour', op: 'anyOf', values: ['red'] }] })).toEqual({ error: expect.stringContaining('colour') })
    expect(find({ items: [{ field: 'status', op: 'contains', values: ['Fin'] }] })).toHaveProperty('error')
    expect(find({ items: [{ field: 'status', op: 'empty' }] })).toHaveProperty('error')
    expect(find({ items: [{ field: 'status', op: 'anyOf', values: ['Lost'] }] })).toHaveProperty('error')
    expect(find({ items: [{ field: 'uploadedBy', op: 'anyOf', values: ['someone'] }] })).toHaveProperty('error')
    expect(find({ items: [{ field: 'name', op: 'contains', values: [] }] })).toHaveProperty('error')
    expect(find({ match: 'some', items: [] })).toHaveProperty('error')
    expect(parseFind('{not json')).toHaveProperty('error')
  })

  it('keeps groups one level deep and searches short', () => {
    const deep = { items: [{ match: 'any', items: [{ match: 'all', items: [] }] }] }
    expect(find(deep)).toEqual({ error: "A group can't hold another group." })
    const many = { items: Array.from({ length: MAX_FIND_CONDITIONS + 1 }, () => ({ field: 'name', op: 'contains', values: ['a'] })) }
    expect(find(many)).toHaveProperty('error')
  })

  it('comes through the list filters, and a bad one is refused there', () => {
    const ok = parseListFilters(new URLSearchParams({ find: JSON.stringify({ items: [{ field: 'name', op: 'is', values: ['a.pdf'] }] }) }))
    expect(ok).toHaveProperty('find.items.0.op', 'is')
    expect(parseListFilters(new URLSearchParams({ find: '[]' }))).toHaveProperty('error')
  })

  it('searches by file type, by the kinds uploads know and other', () => {
    expect(find({ items: [{ field: 'fileType', op: 'noneOf', values: ['pdf', 'other'] }] })).toEqual({
      match: 'all', items: [{ field: 'fileType', op: 'noneOf', values: ['pdf', 'other'] }],
    })
    expect(find({ items: [{ field: 'fileType', op: 'anyOf', values: ['zip'] }] })).toHaveProperty('error')
    expect(find({ items: [{ field: 'fileType', op: 'empty' }] })).toHaveProperty('error')
  })

  it("the database reads a file's kind from every ending uploads know", () => {
    const sql = readFileSync('supabase/migrations/20261204000001_file_type_find.sql', 'utf8')
    for (const type of UPLOAD_FILE_TYPES) {
      for (const ending of Object.keys(type.files)) expect(sql).toContain(`when '${ending}' then '${type.key}'`)
    }
  })
})

describe('findsDue', () => {
  const keeping = (...values: string[]) => ({ field: 'keeping', op: 'anyOf', values })
  it('says when a search asks for what is due for disposal, in a group too', () => {
    expect(findsDue({ match: 'all', items: [keeping('due')] })).toBe(true)
    expect(findsDue({ match: 'all', items: [{ match: 'any', items: [keeping('held', 'due')] }] })).toBe(true)
  })
  it('lets every other search by', () => {
    expect(findsDue(null)).toBe(false)
    expect(findsDue({ match: 'all', items: [keeping('held', 'retained'), { field: 'name', op: 'contains', values: ['due'] }] })).toBe(false)
  })
})

describe('lastFromDay', () => {
  it("counts in the last from the reader's own today, in groups too", () => {
    const find = {
      match: 'all' as const,
      items: [
        { field: 'created', op: 'last', values: ['7'] },
        { field: 'name', op: 'contains', values: ['a'] },
        { match: 'any' as const, items: [{ field: 'created', op: 'last', values: ['1'] }, { field: 'created', op: 'on', values: ['2026-03-01'] }] },
      ],
    }
    expect(lastFromDay(find, '2026-03-02')).toEqual({
      match: 'all',
      items: [
        { field: 'created', op: 'after', values: ['2026-02-23'] },
        { field: 'name', op: 'contains', values: ['a'] },
        { match: 'any', items: [{ field: 'created', op: 'after', values: ['2026-03-01'] }, { field: 'created', op: 'on', values: ['2026-03-01'] }] },
      ],
    })
    expect(lastFromDay(null, '2026-03-02')).toBeNull()
  })
})
