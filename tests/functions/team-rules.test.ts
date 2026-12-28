import { describe, expect, it } from 'vitest'
import {
  canManageMembers,
  cleanTeamDetails,
  groupMemberIds,
  joiningIds,
  newTeamChoices,
  normalizeMembers,
  normalizeTeamIds,
  personTeamsError,
  selfLockoutError,
  normalizeTeamSettings,
} from '../../supabase/functions/_shared/team-rules.ts'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('canManageMembers', () => {
  it('lets a global admin or that team\'s admin manage it, and nobody else', () => {
    expect(canManageMembers(true, null)).toBe(true)
    expect(canManageMembers(false, 'team_admin')).toBe(true)
    expect(canManageMembers(false, 'member')).toBe(false)
    expect(canManageMembers(false, null)).toBe(false)
  })
})

describe('normalizeTeamIds', () => {
  it('keeps each team once, treats absent as none and refuses a bad list', () => {
    expect(normalizeTeamIds([A, B, A])).toEqual({ ids: [A, B] })
    expect(normalizeTeamIds(undefined)).toEqual({ ids: [] })
    expect(normalizeTeamIds([A, 'nope'])).toEqual({ error: 'Every team needs a valid id.' })
    expect(normalizeTeamIds('x')).toEqual({ error: 'Teams must be a list.' })
  })
})

describe('personTeamsError', () => {
  const base = { callerId: A, personId: B, globalAdmin: false, adminOf: new Set([A]), add: [] as string[], remove: [] as string[] }

  it('lets a team admin add to and remove from the teams they run', () => {
    expect(personTeamsError({ ...base, add: [A] })).toBeNull()
    expect(personTeamsError({ ...base, remove: [A] })).toBeNull()
  })

  it('refuses teams the caller does not run, an empty change and a team both ways', () => {
    expect(personTeamsError({ ...base, add: [B] })).toMatch(/teams you run/)
    expect(personTeamsError({ ...base, globalAdmin: true, add: [B] })).toBeNull()
    expect(personTeamsError(base)).toMatch(/nothing to change/)
    expect(personTeamsError({ ...base, add: [A], remove: [A] })).toMatch(/added and removed/)
  })

  it('stops a team admin taking themselves out, but not a global admin', () => {
    expect(personTeamsError({ ...base, personId: A, remove: [A] })).toMatch(/cannot remove yourself/)
    expect(personTeamsError({ ...base, personId: A, globalAdmin: true, remove: [A] })).toBeNull()
  })
})

describe('normalizeMembers', () => {
  it('turns the payload into rows', () => {
    expect(normalizeMembers([{ personId: A, role: 'team_admin' }, { personId: B, role: 'member' }])).toEqual({
      rows: [
        { user_id: A, role: 'team_admin' },
        { user_id: B, role: 'member' },
      ],
    })
  })

  it('accepts an empty team', () => {
    expect(normalizeMembers([])).toEqual({ rows: [] })
  })

  it('refuses a non-list, a bad id, an unknown role and a repeated person', () => {
    expect(normalizeMembers('nope')).toHaveProperty('error')
    expect(normalizeMembers([{ personId: 'x', role: 'member' }])).toHaveProperty('error')
    expect(normalizeMembers([{ personId: A, role: 'owner' }])).toHaveProperty('error')
    expect(normalizeMembers([{ personId: A, role: 'member' }, { personId: A, role: 'team_admin' }])).toHaveProperty('error')
  })
})

describe('selfLockoutError', () => {
  it('stops a team admin removing or demoting themselves', () => {
    expect(selfLockoutError(A, false, [{ user_id: B, role: 'team_admin' }])).not.toBeNull()
    expect(selfLockoutError(A, false, [{ user_id: A, role: 'member' }])).not.toBeNull()
  })

  it('allows a team admin who stays one, and any global admin', () => {
    expect(selfLockoutError(A, false, [{ user_id: A, role: 'team_admin' }])).toBeNull()
    expect(selfLockoutError(A, true, [])).toBeNull()
  })
})

describe('cleanTeamDetails', () => {
  it('trims and keeps a valid name and description', () => {
    expect(cleanTeamDetails('  CX & Design ', ' Brand work ')).toEqual({ name: 'CX & Design', description: 'Brand work' })
    expect(cleanTeamDetails('HR', undefined)).toEqual({ name: 'HR', description: '' })
  })

  it('refuses a blank or over-long name, and an over-long description', () => {
    expect(cleanTeamDetails('  ', '')).toHaveProperty('error')
    expect(cleanTeamDetails('x'.repeat(201), '')).toHaveProperty('error')
    expect(cleanTeamDetails('HR', 'x'.repeat(1001))).toHaveProperty('error')
  })
})

describe('normalizeTeamSettings', () => {
  it('cleans the email and drops repeated ids', () => {
    expect(normalizeTeamSettings({ email: ' CX@NTT.example ', approverIds: [A, A] })).toEqual({
      value: { email: 'cx@ntt.example', approverIds: [A] },
    })
  })

  it('refuses a bad email and ids that are not ids', () => {
    expect(normalizeTeamSettings({ email: 'not an email' })).toHaveProperty('error')
    expect(normalizeTeamSettings({ approverIds: ['x'] })).toHaveProperty('error')
  })
})

describe('joiningIds', () => {
  it('names only the people not already in the team, so a member disabled since stays without blocking the save', () => {
    const rows = [{ user_id: A, role: 'member' as const }, { user_id: B, role: 'team_admin' as const }]
    expect(joiningIds(rows, [A])).toEqual([B])
    expect(joiningIds(rows, [A, B])).toEqual([])
    expect(joiningIds(rows, [])).toEqual([A, B])
  })
})

describe('newTeamChoices', () => {
  it('checks only newly added approvers, so what is saved stays allowed', () => {
    const saved = { approverIds: [A] }
    expect(newTeamChoices({ email: 'x@y.co', approverIds: [A] }, saved)).toEqual({ approverIds: [] })
    expect(newTeamChoices({ email: '', approverIds: [A.toUpperCase(), B] }, saved)).toEqual({ approverIds: [B] })
  })
})

describe('groupMemberIds', () => {
  it('lower-cases ids so a caller can\'t slip themselves in with capitals', () => {
    const ids = groupMemberIds([A.toUpperCase(), B])
    expect(ids).toEqual([A, B])
    expect(ids?.includes(A)).toBe(true)
  })

  it('keeps one of each, however it was spelt', () => {
    expect(groupMemberIds([A, A.toUpperCase()])).toEqual([A])
  })

  it('takes nothing as none and refuses what is not a list of ids', () => {
    expect(groupMemberIds(undefined)).toEqual([])
    expect(groupMemberIds(null)).toEqual([])
    expect(groupMemberIds('x')).toBeNull()
    expect(groupMemberIds([A, 'nope'])).toBeNull()
  })
})
