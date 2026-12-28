import { describe, expect, it } from 'vitest'
import {
  AUDITORS_ONLY,
  CLIENT_HISTORY_REFUSAL,
  csvCell,
  csvOf,
  csvWhen,
  cursorIsOurs,
  cursorOf,
  entryOf,
  parseAuditFilters,
  parseCursor,
  dashboardFilterText,
  parseDashboardDays,
  parseDashboardFilter,
  parseLimit,
  parseScope,
  plainName,
  PROJECT_LOG_REFUSAL,
  recordHistoryRefusal,
  scopeRefusal,
  searchText,
  signedCursor,
  TEAM_LOG_REFUSAL,
  type AuditFilters,
  type AuditReader,
} from '../../supabase/functions/_shared/audit-rules.ts'

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const TEAM = id(1)
const OTHER_TEAM = id(2)
const PROJECT = id(3)
const OTHER_PROJECT = id(4)

const nobody: AuditReader = { auditor: false, adminTeamIds: [], ownedEngagementIds: [] }
const auditor: AuditReader = { ...nobody, auditor: true }
const teamAdmin: AuditReader = { ...nobody, adminTeamIds: [TEAM] }
const owner: AuditReader = { ...nobody, ownedEngagementIds: [PROJECT] }

describe('parseScope', () => {
  it('reads all, a team and an engagement', () => {
    expect(parseScope('all', null)).toEqual({ ok: true, scope: { kind: 'all' } })
    expect(parseScope('team', TEAM.toUpperCase())).toEqual({ ok: true, scope: { kind: 'team', id: TEAM } })
    expect(parseScope('project', PROJECT)).toEqual({ ok: true, scope: { kind: 'project', id: PROJECT } })
  })

  it('refuses anything else, and a team or engagement without its id', () => {
    expect(parseScope('everything', null)).toEqual({ ok: false, error: 'scope must be all, team or project.' })
    expect(parseScope(undefined, TEAM).ok).toBe(false)
    expect(parseScope('team', 'x')).toEqual({ ok: false, error: 'A valid team id is required.' })
    expect(parseScope('project', null)).toEqual({ ok: false, error: 'A valid engagement id is required.' })
  })
})

describe('scopeRefusal', () => {
  const all = { kind: 'all' } as const
  const team = { kind: 'team', id: TEAM } as const
  const project = { kind: 'project', id: PROJECT } as const

  it('lets an auditor read everything, a team or engagement that has gone included', () => {
    expect(scopeRefusal(all, auditor, null)).toBeNull()
    expect(scopeRefusal(team, auditor, null)).toBeNull()
    expect(scopeRefusal(project, auditor, null)).toBeNull()
  })

  it('keeps the whole log to auditors: a team admin, an owner and a global admin who is neither are refused', () => {
    // A global admin is not in the reader at all, so they stand as nobody does.
    for (const reader of [nobody, teamAdmin, owner]) expect(scopeRefusal(all, reader, null)).toBe(AUDITORS_ONLY)
  })

  it('gives a team to its own admins only', () => {
    expect(scopeRefusal(team, teamAdmin, null)).toBeNull()
    expect(scopeRefusal({ kind: 'team', id: OTHER_TEAM }, teamAdmin, null)).toBe(TEAM_LOG_REFUSAL)
    expect(scopeRefusal(team, owner, null)).toBe(TEAM_LOG_REFUSAL)
    expect(scopeRefusal(team, nobody, null)).toBe(TEAM_LOG_REFUSAL)
  })

  it('gives an engagement to its owners and its team admins', () => {
    expect(scopeRefusal(project, owner, OTHER_TEAM)).toBeNull()
    expect(scopeRefusal(project, teamAdmin, TEAM)).toBeNull()
    expect(scopeRefusal(project, teamAdmin, OTHER_TEAM)).toBe(PROJECT_LOG_REFUSAL)
    expect(scopeRefusal({ kind: 'project', id: OTHER_PROJECT }, owner, TEAM)).toBe(PROJECT_LOG_REFUSAL)
    expect(scopeRefusal(project, nobody, TEAM)).toBe(PROJECT_LOG_REFUSAL)
  })

  it('gives an engagement that has gone to its auditors alone', () => {
    expect(scopeRefusal(project, teamAdmin, null)).toBe(PROJECT_LOG_REFUSAL)
  })
})

describe('recordHistoryRefusal', () => {
  it("gives a client's history to its team's admins and auditors", () => {
    expect(recordHistoryRefusal('client', id(5), teamAdmin, TEAM)).toBeNull()
    expect(recordHistoryRefusal('client', id(5), auditor, OTHER_TEAM)).toBeNull()
    expect(recordHistoryRefusal('client', id(5), teamAdmin, OTHER_TEAM)).toBe(CLIENT_HISTORY_REFUSAL)
    expect(recordHistoryRefusal('client', id(5), owner, TEAM)).toBe(CLIENT_HISTORY_REFUSAL)
    expect(recordHistoryRefusal('client', id(5), nobody, TEAM)).toBe(CLIENT_HISTORY_REFUSAL)
  })

  it("gives a client that has gone to auditors alone", () => {
    expect(recordHistoryRefusal('client', id(5), teamAdmin, null)).toBe(CLIENT_HISTORY_REFUSAL)
    expect(recordHistoryRefusal('client', id(5), auditor, null)).toBeNull()
  })

  it("gives an engagement's history to whoever reads its log", () => {
    expect(recordHistoryRefusal('engagement', PROJECT, owner, OTHER_TEAM)).toBeNull()
    expect(recordHistoryRefusal('engagement', PROJECT, teamAdmin, TEAM)).toBeNull()
    expect(recordHistoryRefusal('engagement', PROJECT, auditor, null)).toBeNull()
    expect(recordHistoryRefusal('engagement', OTHER_PROJECT, owner, OTHER_TEAM)).toBe(PROJECT_LOG_REFUSAL)
    expect(recordHistoryRefusal('engagement', PROJECT, nobody, TEAM)).toBe(PROJECT_LOG_REFUSAL)
  })
})

describe('parseAuditFilters', () => {
  const none: AuditFilters = { from: null, to: null, actorIds: null, actions: null, kinds: null, search: null }
  const filters = (raw: Record<string, unknown>) => {
    const parsed = parseAuditFilters(raw)
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.filters
  }
  const error = (raw: Record<string, unknown>) => {
    const parsed = parseAuditFilters(raw)
    return parsed.ok ? null : parsed.error
  }

  it('asks for everything when nothing is sent', () => {
    expect(filters({})).toEqual(none)
    expect(filters({ from: '', actorIds: '', actions: [], search: '  ' })).toEqual(none)
  })

  it('reads lists as commas in a query or as lists in a body, each value once', () => {
    expect(filters({ actions: 'opened, viewed,opened', kinds: 'file' })).toMatchObject({ actions: ['opened', 'viewed'], kinds: ['file'] })
    expect(filters({ actions: ['card_moved'], actorIds: [TEAM.toUpperCase()] })).toMatchObject({ actions: ['card_moved'], actorIds: [TEAM] })
  })

  it('takes whole days, either end open', () => {
    expect(filters({ from: '2026-01-01' })).toMatchObject({ from: '2026-01-01', to: null })
    expect(filters({ from: '2026-01-01', to: '2026-01-01' })).toMatchObject({ from: '2026-01-01', to: '2026-01-01' })
    expect(error({ from: '01/02/2026' })).toBe('from and to must be days, as 2026-01-31.')
    expect(error({ to: '2026-02-30' })).toBe('from and to must be days, as 2026-01-31.')
    expect(error({ from: '2026-02-01', to: '2026-01-01' })).toBe('from must not be after to.')
  })

  it('refuses what is not a person, an action or a kind', () => {
    expect(error({ actorIds: 'me' })).toBe('actorIds must be a list of people.')
    expect(error({ actorIds: 7 })).toBe('actorIds must be a list of people.')
    expect(error({ actions: "opened'; drop table" })).toBe('actions must be a list of action names.')
    expect(error({ kinds: ['File'] })).toBe('kinds must be a list of kinds.')
    expect(error({ actions: [1] })).toBe('actions must be a list of action names.')
  })

  it('caps how much is asked for', () => {
    expect(error({ actions: Array.from({ length: 101 }, (_, n) => `a${n}`) })).toBe('Choose 100 or fewer of each filter.')
    expect(error({ search: 'x'.repeat(201) })).toBe('search must be 200 characters or fewer.')
    expect(error({ search: 5 })).toBe('search must be text.')
    expect(filters({ search: ' 50% off ' }).search).toBe('50% off')
  })

  it('says what was searched for', () => {
    expect(searchText('Everything', none)).toBe('Everything')
    expect(searchText('Team "Tax"', { ...none, from: '2026-01-01', to: '2026-01-31', actorIds: [TEAM, OTHER_TEAM], actions: ['opened', 'viewed'], kinds: ['file'], search: 'letter' }))
      .toBe('Team "Tax". From 2026-01-01. To 2026-01-31. People: 2. Actions: opened, viewed. Kinds: file. Search: "letter"')
  })
})

describe('paging', () => {
  it('gives 100 lines unless asked, and never more than 200', () => {
    expect(parseLimit(null)).toBe(100)
    expect(parseLimit('abc')).toBe(100)
    expect(parseLimit('0')).toBe(100)
    expect(parseLimit('25')).toBe(25)
    expect(parseLimit('5000')).toBe(200)
  })

  it('hands a line back as a cursor it can read again, to the microsecond', () => {
    const cursor = cursorOf({ at: '2026-12-12T14:03:22.123456+00:00', id: 9041 })
    expect(cursor).toBe('2026-12-12T14:03:22.123456Z~9041')
    expect(parseCursor(cursor)).toEqual({ at: '2026-12-12T14:03:22.123456Z', id: 9041, signature: null })
  })

  it('reads no cursor as the first page, and refuses one that is not ours', () => {
    expect(parseCursor(null)).toBeNull()
    expect(parseCursor('')).toBeNull()
    expect(parseCursor('9041')).toBe(false)
    expect(parseCursor("2026-12-12T14:03:22Z~1; select 1")).toBe(false)
    expect(parseCursor(7)).toBe(false)
  })

  it('takes only a cursor it signed for the same search as a later page', async () => {
    const line = { at: '2026-12-12T14:03:22.123456+00:00', id: 9041 }
    const cursor = await signedCursor('secret', 'search A', line)
    expect(cursor).toMatch(/^2026-12-12T14:03:22\.123456Z~9041~[0-9a-f]{64}$/)
    const parsed = parseCursor(cursor)
    if (!parsed) throw new Error('not read')
    expect(parsed).toMatchObject({ at: '2026-12-12T14:03:22.123456Z', id: 9041 })
    expect(await cursorIsOurs('secret', 'search A', parsed)).toBe(true)
    expect(await cursorIsOurs('secret', 'search B', parsed)).toBe(false)
    expect(await cursorIsOurs('other', 'search A', parsed)).toBe(false)
  })

  it('counts a made-up or unsigned cursor as a first page, so it is logged', async () => {
    const madeUp = parseCursor('9999-12-31T23:59:59Z~1')
    const forged = parseCursor(`9999-12-31T23:59:59Z~1~${'a'.repeat(64)}`)
    if (!madeUp || !forged) throw new Error('not read')
    expect(await cursorIsOurs('secret', 'search A', madeUp)).toBe(false)
    expect(await cursorIsOurs('secret', 'search A', forged)).toBe(false)
    // Moved to another line, a signed cursor no longer holds.
    const real = await signedCursor('secret', 'search A', { at: '2026-12-12T14:03:22Z', id: 5 })
    const moved = parseCursor(real.replace('~5~', '~6~'))
    if (!moved) throw new Error('not read')
    expect(await cursorIsOurs('secret', 'search A', moved)).toBe(false)
  })

  it('leaves a cursor unsigned without a secret, and then trusts none', async () => {
    const plain = await signedCursor('', 'search A', { at: '2026-12-12T14:03:22Z', id: 5 })
    expect(plain).toBe('2026-12-12T14:03:22Z~5')
    const parsed = parseCursor(plain)
    if (!parsed) throw new Error('not read')
    expect(await cursorIsOurs('', 'search A', parsed)).toBe(false)
  })
})

describe('entryOf', () => {
  const names = { teams: new Map([[TEAM, 'Tax']]), clients: new Map<string, string>(), engagements: new Map([[PROJECT, 'Year End']]), boards: new Map<string, string>() }

  it('sends a line with the names of its places as they are now, and none for a place that has gone', () => {
    expect(entryOf({
      id: 12, at: '2026-12-12T14:03:22+00:00', actor: id(5), actor_name: 'Thandi Nkosi', action: 'card_moved', target_kind: 'card', target_id: id(6),
      target_name: 'Draft the letter', team_id: TEAM, client_id: id(7), engagement_id: PROJECT, board_id: null, detail: 'From "To Do" to "Done"', imported: false,
    }, names)).toEqual({
      id: 12, atUtc: '2026-12-12T14:03:22+00:00', actorId: id(5), actorName: 'Thandi Nkosi', action: 'card_moved', targetKind: 'card', targetId: id(6),
      targetName: 'Draft the letter', teamId: TEAM, teamName: 'Tax', clientId: id(7), clientName: null, engagementId: PROJECT, engagementName: 'Year End',
      boardId: null, boardName: null, detail: 'From "To Do" to "Done"', imported: false,
    })
  })

  it('reads a nightly job as nobody', () => {
    expect(entryOf({ id: 1, at: 'x', actor: null, actor_name: null, action: 'deleted', target_kind: 'file', imported: true }, names))
      .toMatchObject({ actorId: null, actorName: null, targetId: null, targetName: '', detail: null, imported: true })
  })
})

describe('the CSV', () => {
  it('puts an apostrophe before a cell a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`)
    expect(csvCell('+27 11 555 0100')).toBe("'+27 11 555 0100")
    expect(csvCell('-1')).toBe("'-1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\t=1')).toBe("'\t'=1")
    expect(csvCell('\r=1')).toBe(`"'\r'=1"`)
    expect(csvCell('  =1+1')).toBe("'  =1+1")
  })

  it('makes text of every part after a separator that starts like a formula, as Excel splits on its own', () => {
    // Where the list separator is a semicolon, the part after it is a cell of its own.
    expect(csvCell('Q4 review;=HYPERLINK(A2)')).toBe("Q4 review;'=HYPERLINK(A2)")
    expect(csvCell('a; +1;@SUM(A1)')).toBe("a; '+1;'@SUM(A1)")
    expect(csvCell('a,=1')).toBe(`"a,'=1"`)
    expect(csvCell('a\t-1')).toBe("a\t'-1")
    expect(csvCell('a\n=1')).toBe(`"a\n'=1"`)
    expect(csvCell('a;"=1"')).toBe(`"a;""'=1"""`)
    expect(csvCell('name: Acme; files: 3')).toBe('name: Acme; files: 3')
  })

  it('leaves ordinary text alone, a minus or an at inside it included', () => {
    expect(csvCell('Year-end pack')).toBe('Year-end pack')
    expect(csvCell('thandi@example.com')).toBe('thandi@example.com')
    expect(csvCell('')).toBe('')
  })

  it('quotes commas, quotation marks and line breaks', () => {
    expect(csvCell('Nkosi, Thandi')).toBe('"Nkosi, Thandi"')
    expect(csvCell('From "To Do" to "Done"')).toBe('"From ""To Do"" to ""Done"""')
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"')
  })

  it('writes times in UTC and names as words', () => {
    expect(csvWhen('2026-12-12T16:03:22.5+02:00')).toBe('2026-12-12 14:03:22')
    expect(csvWhen('not a time')).toBe('not a time')
    expect(plainName('card_moved')).toBe('Card moved')
    expect(plainName('audit_log')).toBe('Audit log')
  })

  it('has the header, then a row a line', () => {
    const names = { teams: new Map([[TEAM, 'Tax']]), clients: new Map<string, string>(), engagements: new Map<string, string>(), boards: new Map<string, string>() }
    const line = entryOf({
      id: 2, at: '2026-12-12T14:03:22+00:00', actor: id(5), actor_name: '=cmd', action: 'opened', target_kind: 'file', target_id: id(6),
      target_name: 'Letter, final.docx', team_id: TEAM, detail: null, imported: false,
    }, names)
    const swept = entryOf({ id: 1, at: '2026-12-11T01:15:00+00:00', actor: null, action: 'deleted', target_kind: 'file', target_name: 'Old.pdf', detail: 'After 30 days in the recycle bin' }, names)
    expect(csvOf([line, swept])).toBe(
      'When (UTC),Who,Action,Kind,Item,Team,Client,Project,Board,Detail\r\n' +
      `2026-12-12 14:03:22,'=cmd,Opened,File,"Letter, final.docx",Tax,,,,\r\n` +
      '2026-12-11 01:15:00,Docket (automatic),Deleted,File,Old.pdf,,,,,After 30 days in the recycle bin\r\n',
    )
    expect(csvOf([])).toBe('When (UTC),Who,Action,Kind,Item,Team,Client,Project,Board,Detail\r\n')
  })
})

describe('parseDashboardDays', () => {
  it('takes the spans the dashboard offers, and 30 days when none is named', () => {
    expect(parseDashboardDays(null)).toEqual({ ok: true, days: 30 })
    expect(parseDashboardDays('')).toEqual({ ok: true, days: 30 })
    for (const days of [7, 30, 90, 365]) expect(parseDashboardDays(String(days))).toEqual({ ok: true, days })
  })

  it('refuses any other span', () => {
    for (const raw of ['0', '31', '-7', 'week', '3650']) {
      expect(parseDashboardDays(raw)).toEqual({ ok: false, error: 'days must be 7, 30, 90 or 365.' })
    }
  })
})

describe('parseDashboardFilter', () => {
  const person = 'ACCE5500-0002-4000-8000-000000050000'
  const client = '21be0758-a725-43fb-9b9e-580b9f55acd3'

  it('is no filter when nothing is sent', () => {
    expect(parseDashboardFilter({ action: 'dashboard', scope: 'all', days: '30' })).toEqual({ ok: true, filter: {} })
  })

  it('takes each pick, ids in lower case', () => {
    expect(parseDashboardFilter({
      person, did: 'card_moved', from: '2026-12-01', endings: '["PDF",""]', client, category: 'none', status: 'Final', approval: 'sent_back',
    })).toEqual({
      ok: true,
      filter: {
        person: person.toLowerCase(), action: 'card_moved', from: '2026-12-01', endings: ['pdf', ''], client, category: 'none', status: 'Final', approval: 'sent_back',
      },
    })
    expect(parseDashboardFilter({ category: client })).toEqual({ ok: true, filter: { category: client } })
  })

  it('refuses what is not what it should be', () => {
    expect(parseDashboardFilter({ person: 'sam' })).toEqual({ ok: false, error: 'person must be an id.' })
    expect(parseDashboardFilter({ client: "x' or 1=1" })).toEqual({ ok: false, error: 'client must be an id.' })
    expect(parseDashboardFilter({ did: 'Opened!' })).toEqual({ ok: false, error: 'did must be an action.' })
    expect(parseDashboardFilter({ from: '1 Dec' })).toEqual({ ok: false, error: 'from must be a date, as 2026-12-31.' })
    expect(parseDashboardFilter({ category: 'contracts' })).toEqual({ ok: false, error: 'category must be an id, or none.' })
    expect(parseDashboardFilter({ approval: 'maybe' })).toEqual({ ok: false, error: 'approval must be none, pending, approved or sent_back.' })
    expect(parseDashboardFilter({ status: 'x'.repeat(61) })).toEqual({ ok: false, error: 'status is too long.' })
    for (const endings of ['pdf', '[]', '[1]', '{"a":1}', JSON.stringify(Array(61).fill('pdf'))]) {
      expect(parseDashboardFilter({ endings })).toEqual({ ok: false, error: 'endings must be a list of up to 60 file endings.' })
    }
  })
})

describe('dashboardFilterText', () => {
  it('names what a read was narrowed by', () => {
    expect(dashboardFilterText({})).toBe('')
    expect(dashboardFilterText({ person: 'p' })).toBe(', narrowed by person')
    expect(dashboardFilterText({ endings: ['pdf'], client: 'c' })).toBe(', narrowed by file type and client')
    expect(dashboardFilterText({ person: 'p', action: 'opened', status: 'Final' })).toBe(', narrowed by person, action and status')
  })
})
