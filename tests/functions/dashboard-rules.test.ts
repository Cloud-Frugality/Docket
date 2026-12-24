import { describe, expect, it } from 'vitest'
import {
  CARD_LISTS,
  isUnusual,
  itemNow,
  MAX_DASHBOARD_RANGE,
  parseCardList,
  parseDashboardSpan,
  spanText,
} from '../../supabase/functions/_shared/dashboard-rules.ts'

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`

describe('parseDashboardSpan', () => {
  it('counts the last 30 days when nothing is sent, and the spans offered', () => {
    expect(parseDashboardSpan({})).toEqual({ ok: true, span: { days: 30, start: null, end: null } })
    for (const days of [7, 30, 90, 365]) expect(parseDashboardSpan({ days: String(days) })).toEqual({ ok: true, span: { days, start: null, end: null } })
    expect(parseDashboardSpan({ days: '31' })).toEqual({ ok: false, error: 'days must be 7, 30, 90 or 365.' })
  })

  it('takes two days, both included, in place of the days', () => {
    expect(parseDashboardSpan({ start: '2026-11-01', end: '2026-11-30', days: '7' })).toEqual({ ok: true, span: { days: 30, start: '2026-11-01', end: '2026-11-30' } })
    expect(parseDashboardSpan({ start: '2026-12-24', end: '2026-12-24' })).toEqual({ ok: true, span: { days: 1, start: '2026-12-24', end: '2026-12-24' } })
  })

  it('refuses half a span, one the wrong way round, and one too long', () => {
    expect(parseDashboardSpan({ start: '2026-11-01' })).toEqual({ ok: false, error: 'start and end must both be days, as 2026-11-30.' })
    expect(parseDashboardSpan({ start: '1 Nov', end: '2026-11-30' })).toHaveProperty('ok', false)
    expect(parseDashboardSpan({ start: '2026-12-01', end: '2026-11-01' })).toEqual({ ok: false, error: 'start must not be after end.' })
    expect(parseDashboardSpan({ start: '2025-01-01', end: '2026-12-31' })).toEqual({ ok: false, error: `Pick ${MAX_DASHBOARD_RANGE} days or fewer.` })
  })

  it('says the span for the line in the log', () => {
    expect(spanText({ days: 30, start: null, end: null })).toBe('the last 30 days')
    expect(spanText({ days: 30, start: '2026-11-01', end: '2026-11-30' })).toBe('2026-11-01 to 2026-11-30')
  })
})

describe('parseCardList', () => {
  it('takes the lists the page opens, and nothing else', () => {
    for (const which of CARD_LISTS) expect(parseCardList(which)).toEqual({ ok: true, which })
    for (const raw of [null, '', 'all', 'age5', "open' or 1=1"]) expect(parseCardList(raw)).toEqual({ ok: false, error: 'which must name a list of cards.' })
  })
})

describe('isUnusual', () => {
  it('is five times their own usual for a span this long, and never fewer than twenty', () => {
    // 90 opens in the 90 days before: 30 a month is usual, so 150 in 30 days stands out and 149 doesn't.
    expect(isUnusual(150, 90, 30)).toBe(true)
    expect(isUnusual(149, 90, 30)).toBe(false)
    // Nothing before: a handful is not unusual, twenty is.
    expect(isUnusual(19, 0, 7)).toBe(false)
    expect(isUnusual(20, 0, 7)).toBe(true)
  })
})

describe('itemNow', () => {
  it("gives a file's record now, by its engagement or its client, and its folder", () => {
    expect(itemNow('file', { client_id: id(1), engagement_id: id(2), folder_id: id(3), family_id: id(6), archived_at: null })).toEqual({ gone: false, record: 'engagement', recordId: id(2), folderId: id(3), familyId: id(6) })
    expect(itemNow('file', { client_id: id(1), engagement_id: null, folder_id: null, archived_at: null })).toEqual({ gone: false, record: 'client', recordId: id(1), folderId: null, familyId: null })
    expect(itemNow('file', { client_id: id(1), archived_at: '2026-12-01T00:00:00Z' })).toMatchObject({ gone: true })
  })

  it("gives a card's board, gone with an archived card or board", () => {
    expect(itemNow('card', { board_id: id(4), archived_at: null, board_archived: false })).toEqual({ gone: false, boardId: id(4) })
    expect(itemNow('card', { board_id: id(4), archived_at: null, board_archived: true })).toEqual({ gone: true, boardId: id(4) })
  })

  it('is gone when nothing was found, and nothing for kinds with nowhere to go', () => {
    expect(itemNow('client', null)).toEqual({ gone: true })
    expect(itemNow('engagement', { archived_at: null })).toEqual({ gone: false })
    expect(itemNow('person', { id: id(5) })).toBeNull()
  })
})
