import { describe, expect, it } from 'vitest'
import {
  approvalRight,
  approveCounts,
  approverPool,
  groupPool,
  MAX_GROUP_NAME,
  nextApprovalFor,
  outstandingApprovers,
  parseGroupName,
  isHeld,
  parseRetentionYears,
  placeHoldRefusal,
  retainUntil,
  retentionRefusal,
  ruleFor,
  submitRefusal,
  type ApprovalRule,
} from '../../supabase/functions/_shared/file-approval.ts'

const base = { callerId: 'me', uploaderId: 'author', callerIsGlobalAdmin: false, pool: [] as string[], delegatorIds: [] as string[] }

describe('approverPool', () => {
  it('uses the default approvers, then the team admins, never the uploader', () => {
    expect(approverPool(['a', 'author'], ['x'], 'author')).toEqual(['a'])
    expect(approverPool(['author'], ['x', 'author'], 'author')).toEqual(['x'])
    expect(approverPool([], [], 'author')).toEqual([])
  })
  it('keeps the uploader when none is named', () => {
    expect(approverPool(['author'], [], null)).toEqual(['author'])
  })
})

describe('approvalRight', () => {
  it('never lets the uploader approve', () => {
    expect(approvalRight({ ...base, callerId: 'author', pool: ['author'] })).toMatchObject({ ok: false })
  })
  it('lets the uploader approve when the organisation allows it (no uploader named)', () => {
    expect(approvalRight({ ...base, callerId: 'author', uploaderId: null, pool: ['author'] })).toEqual({ ok: true, actingFor: null })
  })
  it('lets an approver, or their delegate, decide', () => {
    expect(approvalRight({ ...base, pool: ['me'] })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...base, pool: ['boss'], delegatorIds: ['boss'] })).toEqual({ ok: true, actingFor: 'boss' })
    expect(approvalRight({ ...base, pool: ['boss'] })).toMatchObject({ ok: false })
  })
  it('does not let a delegate stand in for the uploader', () => {
    expect(approvalRight({ ...base, pool: ['author'], delegatorIds: ['author'] })).toMatchObject({ ok: false })
  })
  it('falls to a global admin only when there is nobody else', () => {
    expect(approvalRight({ ...base, callerIsGlobalAdmin: true })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...base, callerIsGlobalAdmin: true, pool: ['boss'] })).toMatchObject({ ok: false })
  })
})

describe('submitRefusal', () => {
  const file = { approvalState: 'none', archived: false, isLatest: true }
  it('lets a new or sent-back latest version go', () => {
    expect(submitRefusal(file)).toBeNull()
    expect(submitRefusal({ ...file, approvalState: 'sent_back' })).toBeNull()
  })
  it('refuses a waiting, approved, removed or old version', () => {
    expect(submitRefusal({ ...file, approvalState: 'pending' })).toMatch(/already waiting/)
    expect(submitRefusal({ ...file, approvalState: 'approved' })).toMatch(/already approved/)
    expect(submitRefusal({ ...file, archived: true })).toMatch(/Restore/)
    expect(submitRefusal({ ...file, isLatest: false })).toMatch(/latest version/)
  })
})

describe('retention', () => {
  it('counts whole years from the approval day', () => {
    expect(retainUntil('2026-11-17', 7)).toBe('2033-11-17')
    expect(retainUntil('2024-02-29', 1)).toBe('2025-03-01')
    expect(retainUntil('2026-11-17', null)).toBeNull()
  })
  it('holds a file on hold or inside its period', () => {
    expect(retentionRefusal({ onHold: true, retainUntil: null }, '2026-11-17')).toMatch(/on hold/)
    expect(retentionRefusal({ onHold: false, retainUntil: '2033-11-17' }, '2026-11-17')).toMatch(/2033-11-17/)
    expect(retentionRefusal({ onHold: false, retainUntil: '2026-11-17' }, '2026-11-17')).toBeNull()
    expect(retentionRefusal({ onHold: false, retainUntil: null }, '2026-11-17')).toBeNull()
  })
  it('reads a period as whole years, or none', () => {
    expect(parseRetentionYears('')).toEqual({ ok: true, years: null })
    expect(parseRetentionYears(7)).toEqual({ ok: true, years: 7 })
    expect(parseRetentionYears('5')).toEqual({ ok: true, years: 5 })
    expect(parseRetentionYears(0)).toMatchObject({ ok: false })
    expect(parseRetentionYears(1.5)).toMatchObject({ ok: false })
    expect(parseRetentionYears(101)).toMatchObject({ ok: false })
  })
})

describe('ruleFor', () => {
  const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ teamId: null, clientId: null, engagementId: null, categoryId: 'contract', groupId: 'g', ...over })
  const rules = [
    rule({ teamId: 'team', groupId: 'team-group' }),
    rule({ clientId: 'client', groupId: 'client-group' }),
    rule({ engagementId: 'eng', groupId: 'eng-group' }),
    rule({ teamId: 'team', categoryId: 'design', groupId: 'architects' }),
  ]
  const file = { engagementId: 'eng', clientId: 'client', teamId: 'team', categoryId: 'contract' }
  it('takes the most specific rule: engagement, then client, then team', () => {
    expect(ruleFor(rules, file)).toBe('eng-group')
    expect(ruleFor(rules, { ...file, engagementId: 'other' })).toBe('client-group')
    expect(ruleFor(rules, { ...file, engagementId: 'other', clientId: 'other' })).toBe('team-group')
  })
  it('only matches the file\'s own category', () => {
    expect(ruleFor(rules, { ...file, categoryId: 'design' })).toBe('architects')
    expect(ruleFor(rules, { ...file, categoryId: 'invoice' })).toBeNull()
    expect(ruleFor(rules, { ...file, categoryId: null })).toBeNull()
  })
  it('routes a client\'s own file like an engagement\'s: the client\'s rule, then its team\'s', () => {
    expect(ruleFor(rules, { engagementId: null, clientId: 'client', teamId: 'team', categoryId: 'contract' })).toBe('client-group')
    expect(ruleFor(rules, { engagementId: null, clientId: 'other', teamId: 'team', categoryId: 'contract' })).toBe('team-group')
    expect(ruleFor(rules, { engagementId: null, clientId: 'other', teamId: 'other', categoryId: 'contract' })).toBeNull()
  })
})

describe('groups where everyone must approve', () => {
  it('leaves the uploader out of the group', () => {
    expect(groupPool(['a', 'author', 'b'], 'author')).toEqual(['a', 'b'])
    expect(groupPool(['a', 'author'], null)).toEqual(['a', 'author'])
  })
  it('knows who has still to approve', () => {
    expect(outstandingApprovers(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c'])
    expect(outstandingApprovers(['a'], ['a', 'gone'])).toEqual([])
  })
  it('gives the caller\'s own approval first, then those they stand in for', () => {
    const input = { callerId: 'me', pool: ['me', 'boss', 'other'], delegatorIds: ['boss'], approvedIds: [] as string[] }
    expect(nextApprovalFor(input)).toBe('me')
    expect(nextApprovalFor({ ...input, approvedIds: ['me'] })).toBe('boss')
    expect(nextApprovalFor({ ...input, approvedIds: ['me', 'boss'] })).toBeNull()
  })
  it('gives nothing for someone outside the group', () => {
    expect(nextApprovalFor({ callerId: 'me', pool: ['a'], delegatorIds: ['elsewhere'], approvedIds: [] })).toBeNull()
  })
  it('lets an approver settle a file once nobody left in the group has an approval to give', () => {
    // Cara left the group: Ann and Ben have both approved, so either one's Approve settles it.
    expect(approveCounts({ requiresAll: true, givesFor: null, pool: ['ann', 'ben'], approvedIds: ['ann', 'ben'] })).toBe(true)
    // While someone else is still to approve, a second Approve from Ann counts for nothing.
    expect(approveCounts({ requiresAll: true, givesFor: null, pool: ['ann', 'ben', 'cara'], approvedIds: ['ann', 'ben'] })).toBe(false)
    expect(approveCounts({ requiresAll: true, givesFor: 'cara', pool: ['ann', 'ben', 'cara'], approvedIds: ['ann', 'ben'] })).toBe(true)
    expect(approveCounts({ requiresAll: false, givesFor: null, pool: ['ann'], approvedIds: [] })).toBe(true)
  })
})

describe('parseGroupName', () => {
  it('trims and squeezes spaces', () => {
    expect(parseGroupName('  Legal   Team ')).toEqual({ ok: true, name: 'Legal Team' })
  })
  it('refuses a blank or overlong name', () => {
    expect(parseGroupName('   ')).toMatchObject({ ok: false })
    expect(parseGroupName(7)).toMatchObject({ ok: false })
    expect(parseGroupName('x'.repeat(MAX_GROUP_NAME + 1))).toMatchObject({ ok: false })
  })
})

describe('a hold on a whole client or engagement', () => {
  const none = { client: false, engagement: false }

  it('keeps every file under it, whatever the file itself says', () => {
    expect(isHeld({ onHold: false }, none)).toBe(false)
    expect(isHeld({ onHold: true }, none)).toBe(true)
    expect(isHeld({ onHold: false }, { client: true, engagement: false })).toBe(true)
    expect(isHeld({ onHold: false }, { client: false, engagement: true })).toBe(true)
    expect(isHeld({ onHold: true }, { client: true, engagement: true })).toBe(true)
  })

  it('says which place holds the file, the nearest first', () => {
    expect(placeHoldRefusal(none)).toBeNull()
    expect(placeHoldRefusal({ client: true, engagement: false })).toMatch(/client is on hold/)
    expect(placeHoldRefusal({ client: false, engagement: true })).toMatch(/engagement is on hold/)
    expect(placeHoldRefusal({ client: true, engagement: true })).toMatch(/engagement is on hold/)
  })
})
