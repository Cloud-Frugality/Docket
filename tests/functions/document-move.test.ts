import { describe, expect, it } from 'vitest'
import { leaveRefusal, mayFileOnClient, mayFileOnEngagement, moveTargets, type Mover } from '../../supabase/functions/_shared/document-move.ts'

const who = (over: Partial<Mover> = {}): Mover => ({
  callerId: 'me',
  clientLevel: 2,
  engagementLevel: 2,
  globalAdmin: false,
  teamIds: ['t1'],
  ...over,
})

describe('mayFileOnClient', () => {
  it('needs Clients write', () => {
    expect(mayFileOnClient(who(), 'someone')).toBe(true)
    expect(mayFileOnClient(who({ clientLevel: 0 }), 'me')).toBe(false)
  })

  it('at Own, only a client the caller created', () => {
    expect(mayFileOnClient(who({ clientLevel: 1 }), 'me')).toBe(true)
    expect(mayFileOnClient(who({ clientLevel: 1 }), 'someone')).toBe(false)
    expect(mayFileOnClient(who({ clientLevel: 1 }), null)).toBe(false)
  })

  it('needs a team, unless a global admin', () => {
    expect(mayFileOnClient(who({ teamIds: [] }), 'me')).toBe(false)
    expect(mayFileOnClient(who({ teamIds: [], globalAdmin: true }), 'me')).toBe(true)
  })
})

describe('mayFileOnEngagement', () => {
  it('needs Engagements write and the owning team', () => {
    expect(mayFileOnEngagement(who(), 't1')).toBe(true)
    expect(mayFileOnEngagement(who(), 't2')).toBe(false)
    expect(mayFileOnEngagement(who({ engagementLevel: 0 }), 't1')).toBe(false)
  })

  it('lets a global admin into any team, but not past the role', () => {
    expect(mayFileOnEngagement(who({ globalAdmin: true }), 't2')).toBe(true)
    expect(mayFileOnEngagement(who({ globalAdmin: true, engagementLevel: 0 }), 't2')).toBe(false)
  })
})

describe('moveTargets', () => {
  const clients = [
    { id: 'c2', name: 'Zeta', createdBy: 'someone' },
    { id: 'c1', name: 'Alpha', createdBy: 'me' },
    { id: 'c3', name: 'Mid', createdBy: 'someone' },
  ]
  const engagements = [
    { id: 'e2', name: 'Support', clientId: 'c2', teamId: 't1' },
    { id: 'e1', name: 'Audit', clientId: 'c2', teamId: 't1' },
    { id: 'e3', name: 'Other team', clientId: 'c2', teamId: 't2' },
    { id: 'e4', name: 'Hidden', clientId: 'c3', teamId: 't2' },
  ]

  it('lists what the caller may add to, by name', () => {
    expect(moveTargets(clients, engagements, who({ clientLevel: 1 }))).toEqual([
      { id: 'c1', name: 'Alpha', canFile: true, engagements: [] },
      { id: 'c2', name: 'Zeta', canFile: false, engagements: [{ id: 'e1', name: 'Audit' }, { id: 'e2', name: 'Support' }] },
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
  const file = { archived: false, onHold: false, retainUntil: null }

  it('lets an ordinary file go', () => {
    expect(leaveRefusal(file, '2026-11-22')).toBeNull()
    expect(leaveRefusal({ ...file, retainUntil: '2026-11-22' }, '2026-11-22')).toBeNull()
  })

  it('keeps a removed, held or retained file where it is', () => {
    expect(leaveRefusal({ ...file, archived: true }, '2026-11-22')).toMatch(/Restore/)
    expect(leaveRefusal({ ...file, onHold: true }, '2026-11-22')).toMatch(/on hold/)
    expect(leaveRefusal({ ...file, retainUntil: '2030-01-01' }, '2026-11-22')).toMatch(/2030-01-01/)
  })
})
