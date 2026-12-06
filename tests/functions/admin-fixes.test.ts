import { describe, expect, it } from 'vitest'
import { isMissingReference, likeExact } from '../../supabase/functions/_shared/validation.ts'
import { dailyCut } from '../../supabase/functions/_shared/alerts.ts'
import { cancelRefusal, lastAttempt } from '../../supabase/functions/_shared/jobs.ts'
import { editsEngagement, engagementArchiveRefusal } from '../../supabase/functions/_shared/engagement-rules.ts'
import { normalizeMembers, normalizeTeamIds, personTeamsError } from '../../supabase/functions/_shared/team-rules.ts'
import { inviteRefusal, normalizePersonDetails } from '../../supabase/functions/_shared/person-rules.ts'

const ME = '11111111-1111-4111-8111-1111111111aa'
const TEAM = '22222222-2222-4222-8222-2222222222bb'

describe('likeExact', () => {
  it('leaves an ordinary address alone', () => {
    expect(likeExact('ann.lee@example.com')).toBe('ann.lee@example.com')
  })
  it('escapes what LIKE reads as any character, so a_b matches only a_b', () => {
    expect(likeExact('a_b%c\\d@example.com')).toBe('a\\_b\\%c\\\\d@example.com')
  })
})

describe('dailyCut when the clocks change', () => {
  // London went back an hour at 01:00 UTC on 25 October 2026: seven was 06:00 UTC the day before, 07:00 UTC after.
  it('is yesterday at seven by yesterday\'s clock, after the clocks go back', () => {
    expect(dailyCut(new Date('2026-10-25T03:00:00Z'), 'Europe/London').toISOString()).toBe('2026-10-24T06:00:00.000Z')
  })
  it('is today at seven by the new clock once seven has come', () => {
    expect(dailyCut(new Date('2026-10-25T07:30:00Z'), 'Europe/London').toISOString()).toBe('2026-10-25T07:00:00.000Z')
  })
  // And forward at 01:00 UTC on 29 March 2026: seven was 07:00 UTC the day before, 06:00 UTC after.
  it('is yesterday at seven by yesterday\'s clock, after the clocks go forward', () => {
    expect(dailyCut(new Date('2026-03-29T03:00:00Z'), 'Europe/London').toISOString()).toBe('2026-03-28T07:00:00.000Z')
    expect(dailyCut(new Date('2026-03-29T06:10:00Z'), 'Europe/London').toISOString()).toBe('2026-03-29T06:00:00.000Z')
  })
})

describe('jobs', () => {
  it('lets every job be stopped but the checks on an upload', () => {
    expect(cancelRefusal('batch')).toBeNull()
    expect(cancelRefusal('delete_client')).toBeNull()
    expect(cancelRefusal('inspect_uploads')).toMatch(/can't be stopped/)
  })
  it('knows the try after two failures is the last', () => {
    expect(lastAttempt(0)).toBe(false)
    expect(lastAttempt(1)).toBe(false)
    expect(lastAttempt(2)).toBe(true)
  })
})

describe('archiving an engagement', () => {
  const nobody = { globalAdmin: false, teamIds: [TEAM], adminTeamIds: [] as string[] }
  const engagement = { teamId: TEAM, archived: false, clientArchived: false }
  it('counts Can edit only with Engagements write that covers it', () => {
    expect(editsEngagement(true, 2, false)).toBe(true)
    expect(editsEngagement(true, 1, true)).toBe(true)
    expect(editsEngagement(true, 1, false)).toBe(false)
    expect(editsEngagement(true, 0, true)).toBe(false)
    expect(editsEngagement(false, 2, true)).toBe(false)
  })
  it('lets a team admin archive without Engagements write, and nobody else', () => {
    const canEdit = editsEngagement(true, 0, true)
    expect(engagementArchiveRefusal({ ...nobody, adminTeamIds: [TEAM] }, { ...engagement, canEdit }, true)).toBeNull()
    expect(engagementArchiveRefusal(nobody, { ...engagement, canEdit }, true)?.status).toBe(403)
  })
})

describe('ids in capitals', () => {
  it('reads a member listed in two spellings as one person twice', () => {
    expect(normalizeMembers([{ personId: ME, role: 'member' }, { personId: ME.toUpperCase(), role: 'team_admin' }])).toEqual({ error: 'A person is listed twice.' })
    expect(normalizeMembers([{ personId: ME.toUpperCase(), role: 'member' }])).toEqual({ rows: [{ user_id: ME, role: 'member' }] })
  })
  it('lower-cases team ids, so a team the caller runs is still theirs', () => {
    const ids = normalizeTeamIds([TEAM.toUpperCase(), TEAM])
    expect(ids).toEqual({ ids: [TEAM] })
    expect(personTeamsError({ callerId: ME, personId: 'x', globalAdmin: false, adminOf: new Set([TEAM]), add: [TEAM], remove: [] })).toBeNull()
  })
  it('still refuses someone as their own delegate', () => {
    expect(normalizePersonDetails({ delegateId: ME.toUpperCase() }, ME)).toEqual({ error: 'A person cannot be their own delegate.' })
  })
})

describe('an invitation the login service will not send', () => {
  it('says to wait when emails to one address are being spaced out', () => {
    expect(inviteRefusal({ status: 429, message: 'email rate limit exceeded' })?.status).toBe(429)
    expect(inviteRefusal({ message: 'For security purposes, you can only request this after 40 seconds.' })?.status).toBe(429)
  })
  it('says the address was not accepted when that is what was wrong', () => {
    expect(inviteRefusal({ status: 400, message: 'Unable to validate email address: invalid format' })).toEqual({ status: 400, error: 'That email address was not accepted. Check it and try again.' })
  })
  it('leaves anything else as a failure of ours', () => {
    expect(inviteRefusal({ status: 500, message: 'Database error saving new user' })).toBeNull()
    expect(inviteRefusal({})).toBeNull()
  })
})

describe('isMissingReference', () => {
  it('is a foreign key violation and nothing else', () => {
    expect(isMissingReference({ code: '23503' })).toBe(true)
    expect(isMissingReference({ code: '23505' })).toBe(false)
    expect(isMissingReference(null)).toBe(false)
  })
})
