import { describe, expect, it } from 'vitest'
import {
  batchSummary,
  columnValueArgs,
  dayRanges,
  isValueColumn,
  MAX_BATCH_ITEMS,
  MAX_COLUMN_VALUES,
  MAX_CREATED_DAYS,
  parseBatch,
  parseListFilters,
  parseSort,
  searchText,
  type ListFilters,
  type ValueScope,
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
  it("drops what PostgREST's or() would read as syntax, and trims", () => {
    expect(searchText('  lease, (final) "v2"  ')).toBe('lease   final   v2')
    expect(searchText('100%*:')).toBe('100')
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
    expect(filtersOf('nameContains=lease,(v2)')).toMatchObject({ nameContains: 'lease  v2' })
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
})

describe('dayRanges', () => {
  it("runs a day from its start to the next day's start, in the organisation's zone", () => {
    expect(dayRanges(['2026-11-03'], 'Africa/Johannesburg')).toEqual([
      { from: '2026-11-02T22:00:00.000Z', to: '2026-11-03T22:00:00.000Z' },
    ])
    expect(dayRanges(['2026-11-03'], 'UTC')).toEqual([{ from: '2026-11-03T00:00:00.000Z', to: '2026-11-04T00:00:00.000Z' }])
  })

  it('joins days that follow one another and keeps the rest apart', () => {
    expect(dayRanges(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-10'], 'UTC')).toEqual([
      { from: '2026-11-01T00:00:00.000Z', to: '2026-11-04T00:00:00.000Z' },
      { from: '2026-11-10T00:00:00.000Z', to: '2026-11-11T00:00:00.000Z' },
    ])
    // Across a month end.
    expect(dayRanges(['2026-11-30', '2026-12-01'], 'UTC')).toHaveLength(1)
  })

  it('makes a day 23 or 25 hours long where the clocks change', () => {
    // New York puts its clocks back on 1 November 2026.
    expect(dayRanges(['2026-11-01'], 'America/New_York')).toEqual([
      { from: '2026-11-01T04:00:00.000Z', to: '2026-11-02T05:00:00.000Z' },
    ])
  })

  it('is empty for no days', () => {
    expect(dayRanges([], 'UTC')).toEqual([])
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
  const scope: ValueScope = {
    callerId: PERSON,
    removed: false,
    ownUploader: null,
    teamId: null,
    reach: { clientIds: new Set([CLIENT]), engagementIds: new Set(), folderIds: new Set([FOLDER]), familyIds: new Set() },
    timeZone: 'UTC',
    today: '2026-11-29',
  }

  it('knows which columns offer their values', () => {
    for (const column of ['workType', 'category', 'filedOn', 'createdOn', 'uploadedBy', 'status']) expect(isValueColumn(column)).toBe(true)
    expect(isValueColumn('name')).toBe(false)
    expect(isValueColumn('size')).toBe(false)
    expect(isValueColumn('constructor')).toBe(false)
  })

  it("passes the list's filters and leaves out the one on the column itself", () => {
    const filters = filtersOf(`types=Contract&statuses=Draft&workTypes=Audit&uploaderIds=${PERSON}&recordIds=${CLIENT}&createdOn=2026-11-01&folderId=${FOLDER}&under=true&nameContains=lease`)
    const forCategory = columnValueArgs('category', filters, scope)
    expect(forCategory).toMatchObject({
      p_user: PERSON,
      p_column: 'category',
      p_types: [],
      p_statuses: ['Draft'],
      p_work_types: ['Audit'],
      p_uploader_ids: [PERSON],
      p_record_ids: [CLIENT],
      p_created_on: ['2026-11-01'],
      p_folder: FOLDER,
      p_under: true,
      p_name_contains: 'lease',
      p_limit: MAX_COLUMN_VALUES + 1,
    })
    expect(columnValueArgs('status', filters, scope)).toMatchObject({ p_statuses: [], p_types: ['Contract'] })
    expect(columnValueArgs('workType', filters, scope)).toMatchObject({ p_work_types: [], p_types: ['Contract'] })
    expect(columnValueArgs('uploadedBy', filters, scope)).toMatchObject({ p_uploader_ids: [], p_types: ['Contract'] })
    expect(columnValueArgs('filedOn', filters, scope)).toMatchObject({ p_record_ids: [], p_types: ['Contract'] })
    expect(columnValueArgs('createdOn', filters, scope)).toMatchObject({ p_created_on: [], p_types: ['Contract'] })
    // The filters as sent are left alone.
    expect(filters.types).toEqual(['Contract'])
  })

  it('carries who is asking: Own, the team, the bin and what they reach', () => {
    const args = columnValueArgs('status', filtersOf('shared=true'), { ...scope, removed: true, ownUploader: PERSON, teamId: CLIENT })
    expect(args).toMatchObject({
      p_removed: true,
      p_own: PERSON,
      p_team: CLIENT,
      p_shared: true,
      p_reach_clients: [CLIENT],
      p_reach_engagements: [],
      p_reach_folders: [FOLDER],
      p_reach_families: [],
      p_time_zone: 'UTC',
      p_today: '2026-11-29',
    })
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
