import { describe, expect, it } from 'vitest'
import {
  approvalRight,
  contentPool,
  coversValue,
  documentValue,
  type Signer,
} from '../../supabase/functions/_shared/document-approval.ts'

const signer = (id: string, over: Partial<Signer> = {}): Signer => ({ id, status: 'active', can_sign: false, signing_limit: null, ...over })
const base = {
  callerId: 'me',
  authorId: 'author',
  callerIsGlobalAdmin: false,
  pool: [] as string[],
  me: signer('me'),
  delegators: [] as Signer[],
  value: 0,
  sameCurrency: true,
}

describe('contentPool', () => {
  it('uses the default approvers, else the team admins, never the author', () => {
    expect(contentPool(['a', 'author'], ['x'], 'author')).toEqual(['a'])
    expect(contentPool(['author'], ['x', 'author'], 'author')).toEqual(['x'])
    expect(contentPool([], [], 'author')).toEqual([])
  })
})

describe('documentValue', () => {
  const fields = [
    {
      type: 'table',
      key: 'fees',
      config: { columns: [{ key: 'item', type: 'text' }, { key: 'amount', type: 'currency' }, { key: 'days', type: 'number' }], show_totals: ['amount', 'days'] },
    },
    { type: 'table', key: 'extras', config: { columns: [{ key: 'cost', type: 'currency' }], show_totals: [] } },
    { type: 'text', key: 'client', config: {} },
  ]
  it('adds up the totalled money columns only', () => {
    const values = { fees: [{ amount: 1000.5, days: 3 }, { amount: '250', days: 2 }], extras: [{ cost: 99 }] }
    expect(documentValue(fields, values)).toBe(1250.5)
    expect(documentValue(fields, {})).toBe(0)
  })
})

describe('coversValue', () => {
  it('needs authority, and a limit at or above the total in the same currency', () => {
    expect(coversValue(signer('a'), 10, true)).toBe(false)
    expect(coversValue(signer('a', { can_sign: true }), 1e9, false)).toBe(true)
    expect(coversValue(signer('a', { can_sign: true, signing_limit: 100 }), 100, true)).toBe(true)
    expect(coversValue(signer('a', { can_sign: true, signing_limit: 100 }), 101, true)).toBe(false)
    expect(coversValue(signer('a', { can_sign: true, signing_limit: 100 }), 1, false)).toBe(false)
    expect(coversValue(signer('a', { can_sign: true, status: 'disabled' }), 1, true)).toBe(false)
  })
})

describe('approvalRight', () => {
  it('never lets the author approve', () => {
    expect(approvalRight({ ...base, step: 'content', callerId: 'author', pool: ['author'] })).toMatchObject({ ok: false })
  })

  it('lets the author approve when no author is named (the organisation allows it)', () => {
    const own = { ...base, callerId: 'author', authorId: null, me: signer('author', { can_sign: true }) }
    expect(contentPool(['author'], [], null)).toEqual(['author'])
    expect(approvalRight({ ...own, step: 'content', pool: ['author'] })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...own, step: 'value', value: 500 })).toEqual({ ok: true, actingFor: null })
  })

  it('lets the content pool, or a delegate of someone in it, approve the content', () => {
    expect(approvalRight({ ...base, step: 'content', pool: ['me'] })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...base, step: 'content', pool: ['boss'], delegators: [signer('boss')] })).toEqual({ ok: true, actingFor: 'boss' })
    expect(approvalRight({ ...base, step: 'content', pool: ['boss'] })).toMatchObject({ ok: false })
  })

  it('falls to the global admins only when the team has no one else', () => {
    expect(approvalRight({ ...base, step: 'content', callerIsGlobalAdmin: true })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...base, step: 'content', callerIsGlobalAdmin: true, pool: ['boss'] })).toMatchObject({ ok: false })
  })

  it('needs authority covering the total for the value', () => {
    const value = { ...base, step: 'value' as const, value: 500 }
    expect(approvalRight({ ...value, me: signer('me', { can_sign: true, signing_limit: 1000 }) })).toEqual({ ok: true, actingFor: null })
    expect(approvalRight({ ...value, me: signer('me', { can_sign: true, signing_limit: 100 }) })).toEqual({
      ok: false,
      reason: "This document's total is above your approval limit.",
    })
    expect(approvalRight({ ...value, delegators: [signer('cfo', { can_sign: true })] })).toEqual({ ok: true, actingFor: 'cfo' })
    expect(approvalRight({ ...value, delegators: [signer('author', { can_sign: true })] })).toMatchObject({ ok: false })
  })
})
