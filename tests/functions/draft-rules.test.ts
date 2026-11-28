import { describe, expect, it } from 'vitest'
import { draftRuleRight } from '../../supabase/functions/_shared/file-approval.ts'

// The approval rules of a client or engagement that has not been saved yet.
// Both are a team's: a new client names its team, a new engagement takes its client's.
describe('draftRuleRight', () => {
  it('needs write on that kind of record', () => {
    expect(draftRuleRight({ writeLevel: 0, inTeam: true, globalAdmin: false })).toBe(false)
    expect(draftRuleRight({ writeLevel: 0, inTeam: false, globalAdmin: true })).toBe(false)
  })

  it("keeps it to the team's members and global admins", () => {
    expect(draftRuleRight({ writeLevel: 1, inTeam: true, globalAdmin: false })).toBe(true)
    expect(draftRuleRight({ writeLevel: 2, inTeam: false, globalAdmin: false })).toBe(false)
    expect(draftRuleRight({ writeLevel: 2, inTeam: false, globalAdmin: true })).toBe(true)
  })
})
