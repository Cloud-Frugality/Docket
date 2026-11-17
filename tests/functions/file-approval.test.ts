import { describe, expect, it } from 'vitest'
import {
  APPROVAL_STATES,
  approvalRight,
  approverPool,
  parseRetentionYears,
  retainUntil,
  retentionRefusal,
  submitRefusal,
} from '../../supabase/functions/_shared/file-approval.ts'
import { APPROVAL_STATES as CLIENT_STATES } from '../../src/lib/document-types'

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

describe('the client mirror', () => {
  it('has the same approval states', () => {
    expect([...CLIENT_STATES]).toEqual([...APPROVAL_STATES])
  })
})
