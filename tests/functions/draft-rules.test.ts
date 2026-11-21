import { describe, expect, it } from 'vitest'
import { draftRuleRight } from '../../supabase/functions/_shared/file-approval.ts'

// The approval rules of a client or engagement that has not been saved yet.
describe('draftRuleRight', () => {
  it('scopes a record with a team as an engagement, and one without as a client', () => {
    expect(draftRuleRight({ teamId: 'team-1', writeLevel: 2, inTeam: true, globalAdmin: false }).scope).toBe('engagement')
    expect(draftRuleRight({ teamId: null, writeLevel: 2, inTeam: false, globalAdmin: false }).scope).toBe('client')
  })

  it('needs write on that kind of record', () => {
    expect(draftRuleRight({ teamId: null, writeLevel: 0, inTeam: false, globalAdmin: true }).allowed).toBe(false)
    expect(draftRuleRight({ teamId: 'team-1', writeLevel: 0, inTeam: true, globalAdmin: false }).allowed).toBe(false)
  })

  it('lets anyone who can write clients set a new client up', () => {
    expect(draftRuleRight({ teamId: null, writeLevel: 1, inTeam: false, globalAdmin: false }).allowed).toBe(true)
  })

  it("keeps a new engagement to its team's members and global admins", () => {
    expect(draftRuleRight({ teamId: 'team-1', writeLevel: 2, inTeam: false, globalAdmin: false }).allowed).toBe(false)
    expect(draftRuleRight({ teamId: 'team-1', writeLevel: 2, inTeam: true, globalAdmin: false }).allowed).toBe(true)
    expect(draftRuleRight({ teamId: 'team-1', writeLevel: 2, inTeam: false, globalAdmin: true }).allowed).toBe(true)
  })
})
