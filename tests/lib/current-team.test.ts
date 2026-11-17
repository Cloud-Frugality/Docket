import { describe, expect, it } from 'vitest'
import { ALL_TEAMS, offersAllTeams, resolveCurrentTeam } from '../../src/lib/current-team'

describe('offersAllTeams', () => {
  it('offers All teams to global admins and to people in several teams', () => {
    expect(offersAllTeams(true, 0)).toBe(true)
    expect(offersAllTeams(false, 2)).toBe(true)
    expect(offersAllTeams(false, 1)).toBe(false)
    expect(offersAllTeams(false, 0)).toBe(false)
  })
})

describe('resolveCurrentTeam', () => {
  it('keeps a stored choice that is still on offer', () => {
    expect(resolveCurrentTeam('b', ['a', 'b'], true)).toBe('b')
    expect(resolveCurrentTeam(ALL_TEAMS, ['a', 'b'], true)).toBe(ALL_TEAMS)
  })

  it('falls back to All teams where offered', () => {
    expect(resolveCurrentTeam('gone', ['a', 'b'], true)).toBe(ALL_TEAMS)
    expect(resolveCurrentTeam(null, [], true)).toBe(ALL_TEAMS)
  })

  it('falls back to the only team, or none', () => {
    expect(resolveCurrentTeam(ALL_TEAMS, ['a'], false)).toBe('a')
    expect(resolveCurrentTeam(null, ['a'], false)).toBe('a')
    expect(resolveCurrentTeam(null, [], false)).toBeNull()
  })
})
