import { describe, expect, it } from 'vitest'
import {
  batchSummary,
  columnValueArgs,
  customColumnKey,
  isValueColumn,
  MAX_BATCH_ITEMS,
  MAX_COLUMN_VALUES,
  MAX_CREATED_DAYS,
  MAX_CUSTOM_FILTERS,
  parseBatch,
  parseCustomFilter,
  parseListFilters,
  parseSort,
  searchText,
  type ListFilters,
  listArgs,
  type ListScope,
} from '../../supabase/functions/_shared/document-list.ts'

const CLIENT = '11111111-1111-4111-8111-111111111111'
const FOLDER = '22222222-2222-4222-8222-222222222222'
const PERSON = '33333333-3333-4333-8333-333333333333'

const filtersOf = (query: string) => {
  const parsed = parseListFilters(new URLSearchParams(query))
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed
}

describe('searchText', () => {
  it('keeps the text as typed, trimmed, since the SQL quotes it', () => {
    expect(searchText("  O'Brien  ")).toBe("O'Brien")
    expect(searchText('Smith, Jones (2) "v2" 10:30 100%')).toBe('Smith, Jones (2) "v2" 10:30 100%')
    expect(filtersOf('search=Contract+(2)&nameContains=a%5Cb').search).toBe('Contract (2)')
    expect(filtersOf('nameContains=a%5Cb').nameContains).toBe('a\\b')
    expect(searchText(null)).toBe('')
    expect(searchText('x'.repeat(300))).toHaveLength(100)
  })
})

describe('parseListFilters', () => {
  it('asks for nothing when nothing is sent', () => {
    expect(filtersOf('')).toEqual({
      shared: false,
      records: [],
      types: [],
      statuses: [],
      approvalStates: [],
      kept: false,
      due: false,
      clientIds: [],
      recordIds: [],
      folderId: null,
      under: false,
      direct: false,
      workTypes: [],
      uploaderIds: [],
      removedByIds: [],
      search: '',
      nameContains: '',
      effective: '',
      createdOn: [],
      createdFrom: '',
      createdTo: '',
      sizes: [],
      custom: [],
      find: null,
    } satisfies ListFilters)
  })

  it('reads lists, leaving out values that mean nothing', () => {
    const f = filtersOf(`records=client,invoice&statuses=Draft,Nope&approvalStates=pending,x&clientIds=${CLIENT},abc&types=Contract, Letter &uploaderIds=${PERSON}`)
    expect(f.records).toEqual(['client'])
    expect(f.statuses).toEqual(['Draft'])
    expect(f.approvalStates).toEqual(['pending'])
    expect(f.clientIds).toEqual([CLIENT])
    expect(f.types).toEqual(['Contract', 'Letter'])
    expect(f.uploaderIds).toEqual([PERSON])
  })

  it('takes a folder alone, or with everything beneath it', () => {
    expect(filtersOf(`folderId=${FOLDER}`)).toMatchObject({ folderId: FOLDER, under: false, direct: false })
    expect(filtersOf(`folderId=${FOLDER}&under=true`)).toMatchObject({ folderId: FOLDER, under: true })
    // `under` means nothing without a folder, and a folder wins over `direct`.
    expect(filtersOf('under=true')).toMatchObject({ folderId: null, under: false })
    expect(filtersOf(`folderId=${FOLDER}&direct=true`)).toMatchObject({ folderId: FOLDER, direct: false })
    expect(filtersOf('direct=true')).toMatchObject({ direct: true })
    expect(filtersOf('folderId=nope&direct=true')).toMatchObject({ folderId: null, direct: true })
  })

  it('cleans the name filter as it cleans the search', () => {
    expect(filtersOf('nameContains=lease,(v2)')).toMatchObject({ nameContains: 'lease,(v2)' })
    expect(filtersOf('search= rent ')).toMatchObject({ search: 'rent' })
  })

  it('reads the days a file was created on, sorted and once each', () => {
    expect(filtersOf('createdOn=2026-11-03,2026-11-01,2026-11-03').createdOn).toEqual(['2026-11-01', '2026-11-03'])
  })

  it('refuses a day that is not one, and too many days', () => {
    expect(parseListFilters(new URLSearchParams('createdOn=yesterday'))).toMatchObject({ error: expect.stringMatching(/yyyy-MM-dd/) })
    expect(parseListFilters(new URLSearchParams('createdOn=2026-13-45'))).toHaveProperty('error')
    const days = Array.from({ length: MAX_CREATED_DAYS + 1 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
    expect(parseListFilters(new URLSearchParams(`createdOn=${days.join(',')}`))).toHaveProperty('error')
    expect(parseListFilters(new URLSearchParams(`createdOn=${days.slice(1).join(',')}`))).not.toHaveProperty('error')
  })

  it('reads a range of days, either end open', () => {
    expect(filtersOf('createdFrom=2026-11-01&createdTo=2026-11-30')).toMatchObject({ createdFrom: '2026-11-01', createdTo: '2026-11-30' })
    expect(filtersOf('createdFrom=2026-11-01')).toMatchObject({ createdFrom: '2026-11-01', createdTo: '' })
    expect(filtersOf('createdTo=2026-11-01')).toMatchObject({ createdFrom: '', createdTo: '2026-11-01' })
    // One day is a range of one.
    expect(filtersOf('createdFrom=2026-11-01&createdTo=2026-11-01')).toMatchObject({ createdFrom: '2026-11-01', createdTo: '2026-11-01' })
  })

  it('refuses a range that is not days, or runs backwards', () => {
    expect(parseListFilters(new URLSearchParams('createdFrom=last week'))).toMatchObject({ error: expect.stringMatching(/yyyy-MM-dd/) })
    expect(parseListFilters(new URLSearchParams('createdTo=2026-02-30'))).toHaveProperty('error')
    expect(parseListFilters(new URLSearchParams('createdFrom=2026-11-30&createdTo=2026-11-01'))).toMatchObject({ error: expect.stringMatching(/other way round/) })
  })

  it('reads size bands, leaving out any it does not know', () => {
    expect(filtersOf('sizes=small,huge,large').sizes).toEqual(['small', 'large'])
  })
})

describe('parseCustomFilter', () => {
  it('reads each field key and its answers, once each and trimmed', () => {
    expect(parseCustomFilter('{"risk":["High"," High ","Low"],"value":[1200],"empty":[]}')).toEqual([
      { key: 'risk', values: ['High', 'Low'] },
      { key: 'value', values: ['1200'] },
    ])
    expect(parseCustomFilter(null)).toEqual([])
    expect(filtersOf(`custom=${encodeURIComponent('{"risk":["High"]}')}`).custom).toEqual([{ key: 'risk', values: ['High'] }])
  })

  it('refuses what is not an object of keys and lists, and a key that is not one', () => {
    for (const raw of ['nope', '[]', '"x"', '{"risk":"High"}', '{"Risk":["High"]}', '{"ri sk":["a"]}', `{"x');drop":["a"]}`, '{"risk":[{"a":1}]}']) {
      expect(parseCustomFilter(raw)).toHaveProperty('error')
    }
    expect(parseCustomFilter(`{"risk":["${'x'.repeat(201)}"]}`)).toHaveProperty('error')
    const many = Object.fromEntries(Array.from({ length: MAX_CUSTOM_FILTERS + 1 }, (_, i) => [`f${i}`, ['a']]))
    expect(parseCustomFilter(JSON.stringify(many))).toHaveProperty('error')
    expect(parseListFilters(new URLSearchParams('custom=nope'))).toHaveProperty('error')
  })
})

describe('parseSort', () => {
  const sortOf = (query: string, removed = false) => parseSort(new URLSearchParams(query), removed)

  it('keeps the usual order when no sort is asked for', () => {
    expect(sortOf('')).toBeNull()
    expect(sortOf('dir=desc')).toBeNull()
  })

  it('maps each column to the register and sorts upward unless told', () => {
    expect(sortOf('sort=name')).toEqual({ column: 'file_name', ascending: true })
    expect(sortOf('sort=workType&dir=asc')).toEqual({ column: 'work_type', ascending: true })
    expect(sortOf('sort=category&dir=desc')).toEqual({ column: 'document_type', ascending: false })
    expect(sortOf('sort=filedOn')).toMatchObject({ column: 'record_name' })
    expect(sortOf('sort=size')).toMatchObject({ column: 'size_bytes' })
    expect(sortOf('sort=created')).toMatchObject({ column: 'created_at' })
    expect(sortOf('sort=uploadedBy')).toMatchObject({ column: 'uploaded_by_name' })
    expect(sortOf('sort=status')).toMatchObject({ column: 'status' })
  })

  it('sorts the recycle bin by when a file was removed', () => {
    expect(sortOf('sort=created&dir=desc', true)).toEqual({ column: 'archived_at', ascending: false })
    expect(sortOf('sort=name', true)).toMatchObject({ column: 'file_name' })
  })

  it('refuses anything else', () => {
    expect(sortOf('sort=storage_path')).toHaveProperty('error')
    expect(sortOf('sort=toString')).toHaveProperty('error')
    expect(sortOf('sort=name&dir=up')).toHaveProperty('error')
    expect(sortOf('dir=sideways')).toHaveProperty('error')
  })
})

describe('columnValueArgs', () => {
  const scope: ListScope = { removed: false, own: false, uploader: null, teamId: null, timeZone: 'UTC', today: '2026-11-29' }

  it('knows which columns offer their values', () => {
    for (const column of ['workType', 'category', 'filedOn', 'createdOn', 'size', 'uploadedBy', 'status']) expect(isValueColumn(column)).toBe(true)
    expect(isValueColumn('name')).toBe(false)
    expect(isValueColumn('constructor')).toBe(false)
    expect(isValueColumn('custom:risk')).toBe(true)
    expect(isValueColumn('custom:')).toBe(false)
    expect(isValueColumn('custom:Bad Key')).toBe(false)
    expect(customColumnKey('custom:contract-value')).toBe('contract-value')
    expect(customColumnKey('category')).toBeNull()
  })

  it("leaves out only the column's own field among the custom filters", () => {
    const filters = filtersOf(`types=Contract&custom=${encodeURIComponent('{"risk":["High"],"region":["North"]}')}`)
    expect(columnValueArgs('custom:risk', filters, PERSON, scope)).toMatchObject({
      p_column: 'custom:risk',
      p_args: { types: ['Contract'], custom: [{ key: 'region', values: ['North'] }] },
    })
    expect(columnValueArgs('category', filters, PERSON, scope).p_args).toMatchObject({ types: [], custom: filters.custom })
  })

  it("passes the list's filters and leaves out the one on the column itself", () => {
    const filters = filtersOf(`types=Contract&statuses=Draft&workTypes=Audit&uploaderIds=${PERSON}&recordIds=${CLIENT}&createdOn=2026-11-01&folderId=${FOLDER}&under=true&nameContains=lease`)
    const forCategory = columnValueArgs('category', filters, PERSON, scope)
    expect(forCategory).toMatchObject({
      p_user: PERSON,
      p_column: 'category',
      p_limit: MAX_COLUMN_VALUES + 1,
      p_args: {
        types: [],
        statuses: ['Draft'],
        workTypes: ['Audit'],
        uploaderIds: [PERSON],
        recordIds: [CLIENT],
        createdOn: ['2026-11-01'],
        folderId: FOLDER,
        under: true,
        nameContains: 'lease',
      },
    })
    const args = (column: string) => columnValueArgs(column, filters, PERSON, scope).p_args
    expect(args('status')).toMatchObject({ statuses: [], types: ['Contract'] })
    expect(args('workType')).toMatchObject({ workTypes: [], types: ['Contract'] })
    expect(args('uploadedBy')).toMatchObject({ uploaderIds: [], types: ['Contract'] })
    expect(args('filedOn')).toMatchObject({ recordIds: [], types: ['Contract'] })
    expect(args('createdOn')).toMatchObject({ createdOn: [], types: ['Contract'] })
    expect(columnValueArgs('size', filtersOf('sizes=small&types=Contract'), PERSON, scope).p_args).toMatchObject({ sizes: [], types: ['Contract'] })
    // The filters as sent are left alone.
    expect(filters.types).toEqual(['Contract'])
  })
})

describe('listArgs', () => {
  it('carries who is asking: Own, the team, the bin, the day and the zone', () => {
    const args = listArgs(filtersOf('shared=true'), { removed: true, own: true, uploader: PERSON, teamId: CLIENT, timeZone: 'UTC', today: '2026-11-29' })
    expect(args).toMatchObject({ removed: true, own: true, uploader: PERSON, teamId: CLIENT, shared: true, timeZone: 'UTC', today: '2026-11-29' })
  })
})

describe('parseBatch', () => {
  const item = { record: 'client', documentId: CLIENT }

  it('reads the action and the files', () => {
    expect(parseBatch({ do: 'remove', items: [item, { record: 'engagement', documentId: FOLDER, extra: 1 }] })).toEqual({
      ok: true,
      action: 'remove',
      items: [item, { record: 'engagement', documentId: FOLDER }],
    })
    for (const action of ['restore', 'purge', 'submit', 'dispose', 'extend_retention', 'move', 'copy']) {
      expect(parseBatch({ do: action, items: [item] })).toMatchObject({ ok: true, action })
    }
  })

  it('refuses an action it does not know', () => {
    expect(parseBatch({ do: 'decide', items: [item] })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'set_hold', items: [item] })).toMatchObject({ ok: false })
    expect(parseBatch({ items: [item] })).toMatchObject({ ok: false })
  })

  it('needs at least one file and no more than the cap', () => {
    expect(parseBatch({ do: 'remove', items: [] })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'remove' })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'remove', items: 'all' })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'remove', items: Array(MAX_BATCH_ITEMS).fill(item) })).toMatchObject({ ok: true })
    const over = parseBatch({ do: 'remove', items: Array(MAX_BATCH_ITEMS + 1).fill(item) })
    expect(over).toMatchObject({ ok: false, error: expect.stringContaining(String(MAX_BATCH_ITEMS)) })
  })

  it('refuses the whole batch when one file is not named properly', () => {
    expect(parseBatch({ do: 'remove', items: [item, { record: 'feature_request', documentId: CLIENT }] })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'remove', items: [item, { record: 'client', documentId: 'abc' }] })).toMatchObject({ ok: false })
    expect(parseBatch({ do: 'remove', items: [null] })).toMatchObject({ ok: false })
  })
})

describe('batchSummary', () => {
  it('counts what went through and what did not', () => {
    const results = [
      { documentId: 'a', ok: true as const },
      { documentId: 'b', ok: false as const, error: 'This file is on hold.' },
      { documentId: 'c', ok: true as const },
    ]
    expect(batchSummary(results)).toEqual({ results, done: 2, failed: 1 })
    expect(batchSummary([])).toEqual({ results: [], done: 0, failed: 0 })
  })
})
