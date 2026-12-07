import { describe, expect, it } from 'vitest'
import {
  CHECKOUT_HOURS,
  checkedOutMessage,
  checkInRefusal,
  checkOutRightRefusal,
  checkoutCutoff,
  checkoutMarks,
  checkOutRefusal,
  liveCheckout,
  parseCheckoutNote,
  printDateTime,
} from '../../supabase/functions/_shared/document-checkout.ts'

const now = new Date('2026-11-29T12:00:00.000Z')
const thandi = { by: 'u1', byName: 'Thandi Nkosi', at: '2026-11-29T08:30:00.000Z' }

describe('liveCheckout', () => {
  it('holds for eight hours, then counts as none', () => {
    expect(CHECKOUT_HOURS).toBe(8)
    expect(checkoutCutoff(now)).toBe('2026-11-29T04:00:00.000Z')
    expect(liveCheckout(thandi, now)).toBe(thandi)
    expect(liveCheckout({ ...thandi, at: '2026-11-29T04:00:01.000Z' }, now)).not.toBeNull()
    expect(liveCheckout({ ...thandi, at: '2026-11-29T04:00:00.000Z' }, now)).toBeNull()
    expect(liveCheckout({ ...thandi, at: '2026-11-28T08:30:00.000Z' }, now)).toBeNull()
  })

  it('reads nothing and a bad time as none', () => {
    expect(liveCheckout(null, now)).toBeNull()
    expect(liveCheckout({ ...thandi, at: 'not a time' }, now)).toBeNull()
  })
})

describe('printDateTime', () => {
  it('prints in the organisation zone and date format, on a 24-hour clock', () => {
    expect(printDateTime('2026-11-29T08:30:00.000Z', 'Africa/Johannesburg', 'dd MMM yyyy')).toBe('29 Nov 2026 10:30')
    expect(printDateTime('2026-11-29T08:30:00.000Z', 'Africa/Johannesburg', 'dd/MM/yyyy')).toBe('29/11/2026 10:30')
    expect(printDateTime('2026-11-29T08:30:00.000Z', 'Africa/Johannesburg', 'MM/dd/yyyy')).toBe('11/29/2026 10:30')
    expect(printDateTime('2026-11-29T08:30:00.000Z', 'Africa/Johannesburg', 'yyyy-MM-dd')).toBe('2026-11-29 10:30')
  })

  it('moves to the next day where the zone is past midnight', () => {
    expect(printDateTime('2026-12-31T23:30:00.000Z', 'Africa/Nairobi', 'dd MMM yyyy')).toBe('01 Jan 2027 02:30')
  })
})

describe('the refusals', () => {
  const zone = 'Africa/Johannesburg'
  const format = 'dd MMM yyyy'
  const message = 'Thandi Nkosi is editing this file (since 29 Nov 2026 10:30).'

  it('names who has it out and since when', () => {
    expect(checkedOutMessage(thandi, zone, format)).toBe(message)
  })

  it('lets only the holder check it out or add a version while it holds', () => {
    expect(checkOutRefusal('u2', thandi, zone, format)).toBe(message)
    expect(checkOutRefusal('u1', thandi, zone, format)).toBeNull()
    expect(checkOutRefusal('u2', null, zone, format)).toBeNull()
  })

  it('lets the holder, its team admins and global admins check it in', () => {
    const who = (callerId: string, globalAdmin = false, teamAdmin = false) => ({ callerId, globalAdmin, teamAdmin })
    expect(checkInRefusal(who('u1'), thandi, zone, format)).toBeNull()
    expect(checkInRefusal(who('u2', true), thandi, zone, format)).toBeNull()
    expect(checkInRefusal(who('u2', false, true), thandi, zone, format)).toBeNull()
    expect(checkInRefusal(who('u2'), thandi, zone, format)).toBe(`${message} Only they or an admin of its team can check it in.`)
  })
})

describe('parseCheckoutNote', () => {
  it('takes no note, a trimmed note, and refuses one too long or not text', () => {
    expect(parseCheckoutNote(undefined)).toEqual({ value: null })
    expect(parseCheckoutNote('   ')).toEqual({ value: null })
    expect(parseCheckoutNote('  Redlining clause 4 ')).toEqual({ value: 'Redlining clause 4' })
    expect(parseCheckoutNote('x'.repeat(1001))).toHaveProperty('error')
    expect(parseCheckoutNote(42)).toHaveProperty('error')
  })
})

describe('checkoutMarks', () => {
  it('names the holder and says whether it is the caller', () => {
    expect(checkoutMarks('u1', thandi)).toEqual({ checkedOutBy: 'Thandi Nkosi', checkedOutByMe: true })
    expect(checkoutMarks('u2', thandi)).toEqual({ checkedOutBy: 'Thandi Nkosi', checkedOutByMe: false })
    expect(checkoutMarks('u2', null)).toEqual({ checkedOutBy: null, checkedOutByMe: false })
  })
})

describe('checkOutRightRefusal', () => {
  it('is for whoever can add a version through the file\'s record', () => {
    expect(checkOutRightRefusal(2, false)).toBeNull()
    expect(checkOutRightRefusal(1, true)).toBeNull()
    expect(checkOutRightRefusal(1, false)).toMatch(/add a version/)
    expect(checkOutRightRefusal(0, true)).toMatch(/add a version/)
  })
})
