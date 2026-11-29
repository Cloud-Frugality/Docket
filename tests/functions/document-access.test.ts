import { describe, expect, it } from 'vitest'
import {
  accessSummary,
  foldersWithin,
  LOCKED_SHARE,
  mayManageAccess,
  mayRemoveShare,
  ownScopeFilter,
  ownWriteRefusal,
  parseAccessPeople,
  parseAccessTarget,
  parseShareExpiry,
  placeRefusal,
  reachParts,
  rowInReach,
  type Reach,
} from '../../supabase/functions/_shared/document-access.ts'

const ID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

// Contracts > Signed > 2026, beside Notes > Private.
const FOLDERS = [
  { id: 'contracts', parentId: null },
  { id: 'signed', parentId: 'contracts' },
  { id: '2026', parentId: 'signed' },
  { id: 'notes', parentId: null },
  { id: 'private', parentId: 'notes' },
]

const reach = (over: Partial<Reach> = {}): Reach => ({
  clientIds: new Set(),
  engagementIds: new Set(),
  folderIds: new Set(),
  familyIds: new Set(),
  ...over,
})

describe('foldersWithin', () => {
  it('takes in every folder beneath the ones named', () => {
    expect([...foldersWithin(FOLDERS, new Set(['contracts']))].sort()).toEqual(['2026', 'contracts', 'signed'])
  })

  it('is empty when no folder is named', () => {
    expect(foldersWithin(FOLDERS, new Set()).size).toBe(0)
  })

  it('does not hang on a loop of folders', () => {
    const loop = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ]
    expect([...foldersWithin(loop, new Set(['a']))].sort()).toEqual(['a', 'b'])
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

  it('refuses anything else', () => {
    expect(parseAccessTarget({ kind: 'team', id: ID })).toEqual({ error: 'Invalid item.' })
    expect(parseAccessTarget({ kind: 'client', id: 'nope' })).toEqual({ error: 'Invalid item.' })
  })
})

describe('parseAccessPeople', () => {
  it('keeps one row a person, Can edit if either asked for it', () => {
    expect(parseAccessPeople([{ personId: ID }, { personId: ID, canEdit: true }, { personId: OTHER, canEdit: false }])).toEqual([
      { personId: ID, canEdit: true },
      { personId: OTHER, canEdit: false },
    ])
  })

  it('treats nothing sent as nobody', () => {
    expect(parseAccessPeople(undefined)).toEqual([])
  })

  it('refuses a bad list or a bad id', () => {
    expect(parseAccessPeople('x')).toHaveProperty('error')
    expect(parseAccessPeople([{ personId: 'x' }])).toHaveProperty('error')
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

describe('mayRemoveShare', () => {
  const base = { callerId: 'me', sharedBy: 'ann', globalAdmin: false, adminTeamIds: [] as string[], teamId: 't1' }

  it('lets whoever shared it take it back', () => {
    expect(mayRemoveShare({ ...base, sharedBy: 'me' })).toBe(true)
    expect(mayRemoveShare(base)).toBe(false)
  })

  it('lets the team admins and global admins take it back', () => {
    expect(mayRemoveShare({ ...base, adminTeamIds: ['t1'] })).toBe(true)
    expect(mayRemoveShare({ ...base, adminTeamIds: ['t2'] })).toBe(false)
    expect(mayRemoveShare({ ...base, globalAdmin: true })).toBe(true)
  })
})

describe('parseShareExpiry', () => {
  const now = new Date('2026-11-28T10:00:00Z')

  it('takes no end date as never', () => {
    expect(parseShareExpiry(undefined, now)).toEqual({ ok: true, expiresAt: null })
    expect(parseShareExpiry('', now)).toEqual({ ok: true, expiresAt: null })
  })

  it('lets a share run to the end of the day named', () => {
    expect(parseShareExpiry('2026-12-01', now)).toEqual({ ok: true, expiresAt: '2026-12-01T23:59:59.999Z' })
    expect(parseShareExpiry('2026-11-28', now)).toEqual({ ok: true, expiresAt: '2026-11-28T23:59:59.999Z' })
  })

  it('takes a full time too', () => {
    expect(parseShareExpiry('2026-11-28T12:00:00Z', now)).toEqual({ ok: true, expiresAt: '2026-11-28T12:00:00.000Z' })
  })

  it('refuses the past and nonsense', () => {
    expect(parseShareExpiry('2026-11-27', now).ok).toBe(false)
    expect(parseShareExpiry('2026-11-28T09:00:00Z', now).ok).toBe(false)
    expect(parseShareExpiry('soon', now).ok).toBe(false)
    expect(parseShareExpiry(5, now).ok).toBe(false)
  })
})

describe('the locked share message', () => {
  it('says what to do instead, without an em dash', () => {
    expect(LOCKED_SHARE).toBe("A locked item can't be shared. Add the person to it instead.")
    expect(LOCKED_SHARE).not.toMatch(/—/)
  })
})

describe('accessSummary', () => {
  it('says whether it is locked and how many are added', () => {
    expect(accessSummary(true, 1)).toBe('Locked, 1 person added')
    expect(accessSummary(false, 3)).toBe('Not locked, 3 people added')
    expect(accessSummary(true, 0)).toBe('Locked, nobody added')
  })
})

describe('what the caller reaches', () => {
  const mine = reach({ clientIds: new Set(['c1']), engagementIds: new Set(['e1']), folderIds: new Set(['f1']), familyIds: new Set(['fam1']) })

  it('builds the parts of the filter from what is reached', () => {
    expect(reachParts(mine)).toEqual(['client_id.in.(c1)', 'record_id.in.(e1)', 'folder_id.in.(f1)', 'family_id.in.(fam1)'])
    expect(reachParts(reach())).toEqual([])
  })

  it('gives Own its uploads and what it reaches', () => {
    expect(ownScopeFilter('me', reach({ familyIds: new Set(['fam1']) }))).toBe('uploaded_by.eq.me,family_id.in.(fam1)')
    expect(ownScopeFilter('me', reach())).toBe('uploaded_by.eq.me')
  })

  it('finds a row on a client, in an engagement or folder, or by its family', () => {
    expect(rowInReach({ client_id: 'c1', record_id: 'eX' }, mine)).toBe(true)
    expect(rowInReach({ client_id: 'cX', record_id: 'e1' }, mine)).toBe(true)
    expect(rowInReach({ client_id: 'cX', folder_id: 'f1' }, mine)).toBe(true)
    expect(rowInReach({ client_id: 'cX', family_id: 'fam1' }, mine)).toBe(true)
    expect(rowInReach({ client_id: 'cX', record_id: 'eX', folder_id: null, family_id: 'famX' }, mine)).toBe(false)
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
