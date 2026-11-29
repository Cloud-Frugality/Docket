import { describe, expect, it } from 'vitest'
import {
  leaveRefusal,
  mayFileOnClient,
  mayFileOnEngagement,
  moveTargets,
  moveTeamRefusal,
  type Mover,
} from '../../supabase/functions/_shared/document-move.ts'

const who = (over: Partial<Mover> = {}): Mover => ({
  callerId: 'me',
  clientLevel: 2,
  engagementLevel: 2,
  teamIds: ['t1'],
  ...over,
})

describe('mayFileOnClient', () => {
  it('needs Clients write and Can edit on the client', () => {
    expect(mayFileOnClient(who(), { createdBy: 'someone', canEdit: true })).toBe(true)
    expect(mayFileOnClient(who(), { createdBy: 'someone', canEdit: false })).toBe(false)
    expect(mayFileOnClient(who({ clientLevel: 0 }), { createdBy: 'me', canEdit: true })).toBe(false)
  })

  it('at Own, only a client the caller created', () => {
    expect(mayFileOnClient(who({ clientLevel: 1 }), { createdBy: 'me', canEdit: true })).toBe(true)
    expect(mayFileOnClient(who({ clientLevel: 1 }), { createdBy: 'someone', canEdit: true })).toBe(false)
    expect(mayFileOnClient(who({ clientLevel: 1 }), { createdBy: null, canEdit: true })).toBe(false)
  })
})

describe('mayFileOnEngagement', () => {
  it('needs Engagements write and Can edit on the engagement', () => {
    expect(mayFileOnEngagement(who(), { teamId: 't2', canEdit: true })).toBe(true)
    expect(mayFileOnEngagement(who(), { teamId: 't1', canEdit: false })).toBe(false)
    expect(mayFileOnEngagement(who({ engagementLevel: 0 }), { teamId: 't1', canEdit: true })).toBe(false)
  })

  it("at Own, only an engagement of one of the caller's teams", () => {
    expect(mayFileOnEngagement(who({ engagementLevel: 1 }), { teamId: 't1', canEdit: true })).toBe(true)
    expect(mayFileOnEngagement(who({ engagementLevel: 1 }), { teamId: 't2', canEdit: true })).toBe(false)
  })
})

describe('moveTeamRefusal', () => {
  it('keeps a file in its team', () => {
    expect(moveTeamRefusal('t1', 't1', false)).toBeNull()
    expect(moveTeamRefusal('t1', 't2', false)).toBe('A file can only move within its team.')
  })

  it('lets a global admin move it to another team', () => {
    expect(moveTeamRefusal('t1', 't2', true)).toBeNull()
  })
})

describe('moveTargets', () => {
  const clients = [
    { id: 'c2', name: 'Zeta', createdBy: 'someone', teamId: 't1', canEdit: true },
    { id: 'c1', name: 'Alpha', createdBy: 'me', teamId: 't1', canEdit: true },
    { id: 'c3', name: 'Mid', createdBy: 'someone', teamId: 't2', canEdit: false },
  ]
  const engagements = [
    { id: 'e2', name: 'Support', clientId: 'c2', teamId: 't1', canEdit: true },
    { id: 'e1', name: 'Audit', clientId: 'c2', teamId: 't1', canEdit: true },
    { id: 'e3', name: 'Locked', clientId: 'c2', teamId: 't1', canEdit: false },
    { id: 'e4', name: 'Hidden', clientId: 'c3', teamId: 't2', canEdit: false },
  ]

  it('lists what the caller may add to, by name', () => {
    expect(moveTargets(clients, engagements, who({ clientLevel: 1 }))).toEqual([
      { id: 'c1', name: 'Alpha', teamId: 't1', canFile: true, engagements: [] },
      { id: 'c2', name: 'Zeta', teamId: 't1', canFile: false, engagements: [{ id: 'e1', name: 'Audit' }, { id: 'e2', name: 'Support' }] },
    ])
  })

  it('leaves out a client with nowhere to file', () => {
    const got = moveTargets(clients, engagements, who({ clientLevel: 0 }))
    expect(got.map((c) => c.id)).toEqual(['c2'])
  })

  it('offers nothing to someone who can change neither', () => {
    expect(moveTargets(clients, engagements, who({ clientLevel: 0, engagementLevel: 0 }))).toEqual([])
  })
})

describe('leaveRefusal', () => {
  const file = { archived: false }
  const plain = { onHold: false, retainUntil: null }

  it('lets an ordinary file go', () => {
    expect(leaveRefusal(file, [plain], '2026-11-22')).toBeNull()
    expect(leaveRefusal(file, [{ ...plain, retainUntil: '2026-11-22' }], '2026-11-22')).toBeNull()
  })

  it('keeps a removed, held or retained file where it is', () => {
    expect(leaveRefusal({ archived: true }, [plain], '2026-11-22')).toMatch(/Restore/)
    expect(leaveRefusal(file, [{ ...plain, onHold: true }], '2026-11-22')).toMatch(/on hold/)
    expect(leaveRefusal(file, [{ ...plain, retainUntil: '2030-01-01' }], '2026-11-22')).toMatch(/2030-01-01/)
  })

  it('keeps every version where it is when an older one is held or retained', () => {
    // A new version starts unretained; the approved one before it must still hold the file.
    expect(leaveRefusal(file, [plain, { ...plain, retainUntil: '2030-01-01' }], '2026-11-22')).toMatch(/2030-01-01/)
    expect(leaveRefusal(file, [plain, { ...plain, onHold: true }], '2026-11-22')).toMatch(/on hold/)
    expect(leaveRefusal(file, [{ ...plain, retainUntil: '2028-01-01' }, { ...plain, retainUntil: '2031-06-30' }], '2026-11-22')).toMatch(/2031-06-30/)
  })
})
