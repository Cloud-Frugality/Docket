import { describe, expect, it } from 'vitest'
import {
  accessSummary,
  MANAGERS_ONLY,
  PAST_END,
  RESTRICTED_LIST,
  VIEW_ROWS_ONLY,
  accessChangeRefusal,
  accessStamp,
  endNoLaterThan,
  leavesRestriction,
  newViewRows,
  mayManageAccess,
  ownWriteRefusal,
  parseAccessPeople,
  parseAccessTarget,
  pastEndRefusal,
  pathInReach,
  placeRefusal,
} from '../../supabase/functions/_shared/document-access.ts'

const ID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

const person = (personId: string, canEdit = false, expiresAt: string | null = null) => ({ personId, teamId: null, canEdit, expiresAt })

describe('accessStamp', () => {
  it('is the same for the same list in any order, and differs when anything in it does', () => {
    const list = [person(ID), person(OTHER, true)]
    const stamp = accessStamp(false, list)
    expect(accessStamp(false, [...list].reverse())).toBe(stamp)
    expect(accessStamp(true, list)).not.toBe(stamp)
    expect(accessStamp(false, [person(ID, true), person(OTHER, true)])).not.toBe(stamp)
    expect(accessStamp(false, [person(ID, false, '2027-01-01T00:00:00.000Z'), person(OTHER, true)])).not.toBe(stamp)
    expect(accessStamp(false, [person(ID)])).not.toBe(stamp)
    expect(accessStamp(false, [{ ...person(ID), personId: null, teamId: ID }, person(OTHER, true)])).not.toBe(stamp)
  })
})

describe('newViewRows', () => {
  it('names who is newly given Can view, and who is taken down to it', () => {
    expect(newViewRows([], [person(ID), person(OTHER, true)])).toEqual([person(ID)])
    expect(newViewRows([person(ID, true)], [person(ID)])).toEqual([person(ID)])
    expect(newViewRows([person(ID)], [person(ID, false, '2027-01-01T00:00:00.000Z')])).toEqual([])
  })
})

describe('endNoLaterThan', () => {
  const friday = '2026-12-25T23:59:59.999Z'
  it("cuts what someone gives to the end of their own access, and leaves others' rows", () => {
    const old = person(OTHER)
    expect(endNoLaterThan(friday, [old], [old, person(ID)])).toEqual([old, person(ID, false, friday)])
    expect(endNoLaterThan(friday, [], [person(ID, false, '2027-01-01T23:59:59.999Z')])[0].expiresAt).toBe(friday)
    expect(endNoLaterThan(friday, [], [person(ID, false, '2026-12-24T23:59:59.999Z')])[0].expiresAt).toBe('2026-12-24T23:59:59.999Z')
    expect(endNoLaterThan(null, [], [person(ID)])).toEqual([person(ID)])
  })
})

describe('leavesRestriction', () => {
  it('counts a restriction above, going where there is none', () => {
    expect(leavesRestriction({ id: ID, lockRoot: OTHER }, false)).toBe(true)
    expect(leavesRestriction({ id: ID, lockRoot: OTHER }, true)).toBe(false)
    expect(leavesRestriction({ id: ID, lockRoot: null }, false)).toBe(false)
    // Its own goes with it.
    expect(leavesRestriction({ id: ID, lockRoot: ID }, false)).toBe(false)
  })
})

describe('parseAccessTarget', () => {
  it('takes a client, engagement or folder by its id', () => {
    expect(parseAccessTarget({ kind: 'client', id: ID })).toEqual({ kind: 'client', id: ID, record: null })
    expect(parseAccessTarget({ kind: 'folder', id: ID, record: 'client' })).toEqual({ kind: 'folder', id: ID, record: null })
  })

  it('takes a file by its family and its record', () => {
    expect(parseAccessTarget({ kind: 'file', id: ID, record: 'engagement' })).toEqual({ kind: 'file', id: ID, record: 'engagement' })
    expect(parseAccessTarget({ kind: 'file', id: ID })).toEqual({ error: 'Invalid item.' })
  })

  it('keeps the id in lower case', () => {
    expect(parseAccessTarget({ kind: 'client', id: 'AAAAAAAA-1111-4111-8111-111111111111' })).toEqual({ kind: 'client', id: 'aaaaaaaa-1111-4111-8111-111111111111', record: null })
  })

  it('refuses anything else', () => {
    expect(parseAccessTarget({ kind: 'team', id: ID })).toEqual({ error: 'Invalid item.' })
    expect(parseAccessTarget({ kind: 'client', id: 'nope' })).toEqual({ error: 'Invalid item.' })
  })
})

describe('parseAccessPeople', () => {
  const P = (personId: string, canEdit = false, expiresAt: string | null = null) => ({ personId, teamId: null, canEdit, expiresAt })

  it('keeps one row a person, Can edit if either asked for it', () => {
    expect(parseAccessPeople([{ personId: ID }, { personId: ID, canEdit: true }, { personId: OTHER, canEdit: false }])).toEqual([P(ID, true), P(OTHER)])
  })

  it('takes a team as a row of its own, apart from a person of the same id', () => {
    expect(parseAccessPeople([{ teamId: ID, canEdit: true }, { personId: ID }])).toEqual([
      { personId: null, teamId: ID, canEdit: true, expiresAt: null },
      P(ID),
    ])
  })

  it('refuses a row that names both or neither', () => {
    expect(parseAccessPeople([{ personId: ID, teamId: OTHER }])).toHaveProperty('error')
    expect(parseAccessPeople([{ canEdit: true }])).toHaveProperty('error')
  })

  it('keeps a day as its last moment, and a time as it is', () => {
    expect(parseAccessPeople([{ personId: ID, expiresAt: '2027-01-31' }, { personId: OTHER, expiresAt: '2027-02-01T09:00:00Z' }])).toEqual([
      P(ID, false, '2027-01-31T23:59:59.999Z'),
      P(OTHER, false, '2027-02-01T09:00:00.000Z'),
    ])
  })

  it('keeps an end already past, so a list with someone run out saves again', () => {
    expect(parseAccessPeople([{ personId: ID, expiresAt: '2001-01-01' }])).toEqual([P(ID, false, '2001-01-01T23:59:59.999Z')])
  })

  it('takes the later end when a person comes twice, for good beating any day', () => {
    expect(parseAccessPeople([{ personId: ID, expiresAt: '2027-01-01' }, { personId: ID, expiresAt: '2027-03-01' }])).toEqual([P(ID, false, '2027-03-01T23:59:59.999Z')])
    expect(parseAccessPeople([{ personId: ID, expiresAt: '2027-01-01' }, { personId: ID }])).toEqual([P(ID)])
  })

  it('refuses an end that is not a date', () => {
    expect(parseAccessPeople([{ personId: ID, expiresAt: 'soon' }])).toEqual({ error: 'An end date must be a date.' })
    expect(parseAccessPeople([{ personId: ID, expiresAt: 5 }])).toEqual({ error: 'An end date must be a date.' })
  })

  it('treats nothing sent as nobody', () => {
    expect(parseAccessPeople(undefined)).toEqual([])
  })

  it('keeps ids in lower case, so the same person in capitals is the same row', () => {
    const upper = ID.toUpperCase().replace('4111', '4AAA')
    const lower = upper.toLowerCase()
    expect(parseAccessPeople([{ personId: upper }, { personId: lower, canEdit: true }, { teamId: OTHER.toUpperCase() }])).toEqual([
      P(lower, true),
      { personId: null, teamId: OTHER, canEdit: false, expiresAt: null },
    ])
  })

  it('refuses a bad list or a bad id', () => {
    expect(parseAccessPeople('x')).toHaveProperty('error')
    expect(parseAccessPeople([{ personId: 'x' }])).toHaveProperty('error')
  })
})

describe('accessChangeRefusal', () => {
  const ME = '33333333-3333-4333-8333-333333333333'
  const row = (personId: string, canEdit = false, expiresAt: string | null = null) => ({ personId, teamId: null, canEdit, expiresAt })
  const team = (teamId: string, canEdit = false) => ({ personId: null, teamId, canEdit, expiresAt: null })
  const base = { manager: false, mayAdd: true, locked: false, callerId: ME, restrictedNow: false, restrictedWanted: false, before: [], after: [] }

  it('lets whoever manages it do anything', () => {
    expect(accessChangeRefusal({ ...base, manager: true, mayAdd: false, locked: true, restrictedWanted: true, after: [row(ID, true), team(OTHER, true)] })).toBeNull()
  })

  it('refuses someone who can neither manage nor edit', () => {
    expect(accessChangeRefusal({ ...base, mayAdd: false, after: [row(ID)] })).toBe(MANAGERS_ONLY)
  })

  it('lets an editor give Can view to people and teams', () => {
    expect(accessChangeRefusal({ ...base, after: [row(ID), team(OTHER)] })).toBeNull()
  })

  it('never lets an editor restrict, give Can edit or list themselves', () => {
    expect(accessChangeRefusal({ ...base, restrictedWanted: true })).toBe(MANAGERS_ONLY)
    expect(accessChangeRefusal({ ...base, after: [row(ID, true)] })).toBe(VIEW_ROWS_ONLY)
    expect(accessChangeRefusal({ ...base, after: [row(ME)] })).toBe(VIEW_ROWS_ONLY)
  })

  it('knows the caller sent in capitals, once the list is parsed', () => {
    const sent = parseAccessPeople([{ personId: ME.toUpperCase().replace('4333', '4AAA') }])
    const caller = ME.replace('4333', '4aaa')
    if ('error' in sent) throw new Error(sent.error)
    expect(accessChangeRefusal({ ...base, callerId: caller, after: sent })).toBe(VIEW_ROWS_ONLY)
  })

  it('leaves rows untouched alone, whoever gave them', () => {
    const theirs = { ...row(ID, true, '2027-01-31T23:59:59.999Z'), addedBy: OTHER }
    expect(accessChangeRefusal({ ...base, before: [theirs], after: [row(ID, true, '2027-01-31T23:59:59.999Z'), row(OTHER)] })).toBeNull()
  })

  it('lets an editor change the end of, or take back, only what they gave', () => {
    const mine = { ...row(ID), addedBy: ME }
    const theirs = { ...row(OTHER), addedBy: OTHER }
    expect(accessChangeRefusal({ ...base, before: [mine, theirs], after: [row(ID, false, '2027-01-31T23:59:59.999Z'), row(OTHER)] })).toBeNull()
    expect(accessChangeRefusal({ ...base, before: [mine, theirs], after: [row(OTHER)] })).toBeNull()
    expect(accessChangeRefusal({ ...base, before: [mine, theirs], after: [row(ID)] })).toBe(VIEW_ROWS_ONLY)
    expect(accessChangeRefusal({ ...base, before: [mine, theirs], after: [row(ID), row(OTHER, false, '2027-01-31T23:59:59.999Z')] })).toBe(VIEW_ROWS_ONLY)
  })

  it('leaves the list of something restricted to whoever manages it', () => {
    expect(accessChangeRefusal({ ...base, locked: true, after: [row(ID)] })).toBe(RESTRICTED_LIST)
    expect(accessChangeRefusal({ ...base, locked: true, restrictedNow: true, restrictedWanted: true, after: [row(ID)] })).toBe(RESTRICTED_LIST)
  })
})

describe('mayManageAccess', () => {
  const base = { globalAdmin: false, adminTeamIds: ['t1'], teamId: 't1', uploadedByCaller: false }

  it('lets global admins and the team admins of the item lock it', () => {
    expect(mayManageAccess(base)).toBe(true)
    expect(mayManageAccess({ ...base, teamId: 't2' })).toBe(false)
    expect(mayManageAccess({ ...base, adminTeamIds: [], teamId: 't2', globalAdmin: true })).toBe(true)
  })

  it('lets an uploader lock their own file', () => {
    expect(mayManageAccess({ ...base, adminTeamIds: [], uploadedByCaller: true })).toBe(true)
    expect(mayManageAccess({ ...base, adminTeamIds: [] })).toBe(false)
  })
})

describe('accessSummary', () => {
  it('says whether it is restricted and who is listed', () => {
    expect(accessSummary(true, 1, 0)).toBe('Restricted, 1 person listed')
    expect(accessSummary(false, 3, 1)).toBe('Open to the team, 3 people and 1 team listed')
    expect(accessSummary(false, 0, 2)).toBe('Open to the team, 2 teams listed')
    expect(accessSummary(true, 0, 0)).toBe('Restricted, nobody listed')
  })
})

describe('what the caller reaches', () => {
  // A file's path runs from its client down to itself.
  const path = ['c1', 'e1', 'f1', 'f2', 'fam1']

  it('finds a file reached through anything on its path', () => {
    for (const id of path) expect(pathInReach(path, [id])).toBe(true)
  })

  it('finds nothing when nothing on the path is reached', () => {
    expect(pathInReach(path, ['cX', 'fX'])).toBe(false)
    expect(pathInReach(path, [])).toBe(false)
    expect(pathInReach(null, ['c1'])).toBe(false)
  })
})

describe('placeRefusal', () => {
  it('reads a place the caller does not see as not there', () => {
    expect(placeRefusal(null, 'read', 'client')).toEqual({ status: 404, error: 'Client not found.' })
    expect(placeRefusal({ seen: false, canEdit: true }, 'read', 'folder')).toEqual({ status: 404, error: 'Folder not found.' })
  })

  it('needs Can edit to change it', () => {
    expect(placeRefusal({ seen: true, canEdit: false }, 'read', 'engagement')).toBeNull()
    expect(placeRefusal({ seen: true, canEdit: false }, 'write', 'engagement')).toEqual({ status: 403, error: "You can't make changes to this engagement." })
    expect(placeRefusal({ seen: true, canEdit: true }, 'write', 'engagement')).toBeNull()
  })
})

describe('ownWriteRefusal', () => {
  const OWN = 1
  const ALL = 2

  it('keeps someone at Own to the files they uploaded', () => {
    expect(ownWriteRefusal(OWN, 'file', true, false)).toBeNull()
    expect(ownWriteRefusal(OWN, 'file', false, false)).not.toBeNull()
  })

  it('never lets Own reach a client, engagement or folder', () => {
    for (const kind of ['client', 'engagement', 'folder'] as const) {
      expect(ownWriteRefusal(OWN, kind, true, false)).not.toBeNull()
      expect(ownWriteRefusal(OWN, kind, false, false)).not.toBeNull()
    }
  })

  it('leaves the locks of a team to its admins, whatever their role', () => {
    expect(ownWriteRefusal(OWN, 'client', false, true)).toBeNull()
    expect(ownWriteRefusal(OWN, 'file', false, true)).toBeNull()
  })

  it('leaves All, and None, to the other rules', () => {
    expect(ownWriteRefusal(ALL, 'client', false, false)).toBeNull()
    expect(ownWriteRefusal(ALL, 'file', false, false)).toBeNull()
    expect(ownWriteRefusal(0, 'folder', false, false)).toBeNull()
  })
})

describe('pastEndRefusal', () => {
  const now = new Date('2026-12-19T10:00:00Z')
  const row = (expiresAt: string | null) => ({ personId: ID, teamId: null, canEdit: false, expiresAt })

  it('refuses a new end that is already over', () => {
    expect(pastEndRefusal([], [row('2026-12-02T23:59:59.999Z')], now)).toBe(PAST_END)
  })

  it('refuses an end moved to a day already over', () => {
    expect(pastEndRefusal([row('2027-01-31T23:59:59.999Z')], [row('2026-12-02T23:59:59.999Z')], now)).toBe(PAST_END)
  })

  it('keeps one that had already run out, sent back as it was', () => {
    expect(pastEndRefusal([row('2026-12-02T23:59:59.999Z')], [row('2026-12-02T23:59:59.999Z')], now)).toBeNull()
  })

  it('takes today, a later day, no end, and yesterday for a PC behind UTC', () => {
    expect(pastEndRefusal([], [row('2026-12-19T23:59:59.999Z'), row(null)], now)).toBeNull()
    expect(pastEndRefusal([], [row('2027-06-30T23:59:59.999Z')], now)).toBeNull()
    expect(pastEndRefusal([], [row('2026-12-18T23:59:59.999Z')], now)).toBeNull()
  })
})
