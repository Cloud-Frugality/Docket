import { describe, expect, it } from 'vitest'
import { teamsByPerson } from '../../supabase/functions/_shared/person-teams.ts'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const T1 = '33333333-3333-4333-8333-333333333333'
const T2 = '44444444-4444-4444-8444-444444444444'

describe('teamsByPerson', () => {
  it('groups each person\'s teams, sorted by name, with their role in each', () => {
    const teams = teamsByPerson([
      { user_id: A, team_id: T2, role: 'member', teams: { name: 'Marketing' } },
      { user_id: A, team_id: T1, role: 'team_admin', teams: { name: 'CX & Design' } },
      { user_id: B, team_id: T2, role: 'member', teams: [{ name: 'Marketing' }] },
    ])
    expect(teams.get(A)).toEqual([
      { teamId: T1, name: 'CX & Design', role: 'team_admin' },
      { teamId: T2, name: 'Marketing', role: 'member' },
    ])
    expect(teams.get(B)).toEqual([{ teamId: T2, name: 'Marketing', role: 'member' }])
  })

  it('leaves out a row missing its person, team or name, and reads an odd role as a member', () => {
    const teams = teamsByPerson([
      { user_id: A, team_id: T1, role: 'owner', teams: { name: 'CX & Design' } },
      { user_id: null, team_id: T1, teams: { name: 'CX & Design' } },
      { user_id: B, team_id: T1, teams: null },
      { user_id: B, team_id: undefined, teams: { name: 'Marketing' } },
    ])
    expect(teams.get(A)).toEqual([{ teamId: T1, name: 'CX & Design', role: 'member' }])
    expect(teams.has(B)).toBe(false)
  })

  it('gives nobody any teams from no rows', () => {
    expect(teamsByPerson([]).size).toBe(0)
  })
})
